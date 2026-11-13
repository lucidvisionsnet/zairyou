# __doc__ is written directly above `main`.

import argparse
import json
import re
import sys
from dataclasses import dataclass, asdict, fields, field
from pathlib import Path
from typing import Optional, get_origin, get_args
from xml.etree import ElementTree as ET

NUM_JOUYOU_KANJI = 2136
NUM_KANGXI_RADICALS = 214
VALID_GRADES = (1, 2, 3, 4, 5, 6, 8)
SUPPORTED_KANJIDIC2_FILE_VERSION = 4
JOUYOU_KANJI_JSON_FILENAME = "jouyou_kanji.json"
JOUYOU_KANJI_SVGS_JSON_FILENAME = "jouyou_kanji_svgs.json"
KANGXI_RADICALS_JSON_FILENAME = "kangxi_radicals.json"

@dataclass(frozen=True, order=True)
class Variant:
    glyph: str
    reading: str

@dataclass(frozen=True, order=True)
class Radical:
    glyph: str
    variants: list[Variant]
    meanings: list[str]
    reading: str
    number: int
    """The Kangxi radical number. Valid values are {1, `NUM_KANGXI_RADICALS`}."""

# Kangxi radicals and variants were extracted
# from https://en.wikipedia.org/wiki/Kangxi_radicals
# We modified some meanings to be more intuitive and dropped some variants
# that are very obscure in modern Japanese. Readings were taken from various
# online kanji dictionaries, such as kanji.jitenon.jp.
KANGXI_RADICALS: list[Radical] = [
    Radical("一", [], ["one"], "いち", 1),
    Radical("丨", [], ["line"], "たてぼう", 2),
    Radical("丶", [], ["dot"], "てん", 3),
    Radical("丿", [Variant("乀", "の")], ["slash"], "の", 4),
    Radical("乙", [Variant("乚", "つりばり"), Variant("乛", "つりばり"), Variant("⺄", "つりばり")], ["second"], "おつ", 5),
    Radical("亅", [], ["hook"], "はねぼう", 6),
    Radical("二", [], ["two"], "に", 7),
    Radical("亠", [], ["lid"], "なべぶた", 8),
    Radical("人", [Variant("亻", "にんべん")], ["man"], "ひと", 9),
    Radical("儿", [], ["legs"], "ひとあし", 10),
    Radical("入", [], ["enter"], "いる", 11),
    Radical("八", [Variant("丷", "はち")], ["eight"], "はち", 12),
    Radical("冂", [], ["top enclosure"], "どうがまえ", 13),
    Radical("冖", [], ["cloth cover"], "わかんむり", 14),
    Radical("冫", [], ["ice"], "にすい", 15),
    Radical("几", [], ["table"], "つくえ", 16),
    Radical("凵", [], ["container"], "うけばこ", 17),
    Radical("刀", [Variant("刂", "りっとう"), Variant("⺈", "しょうとう")], ["knife"], "かたな", 18),
    Radical("力", [], ["power"], "ちから", 19),
    Radical("勹", [], ["wrap"], "つつみがまえ", 20),
    Radical("匕", [], ["spoon"], "さじ", 21),
    Radical("匚", [], ["box"], "はこがまえ", 22),
    Radical("匸", [], ["hiding enclosure"], "かくしがまえ", 23),
    Radical("十", [], ["ten"], "じゅう", 24),
    Radical("卜", [], ["divination"], "ぼく", 25),
    Radical("卩", [Variant("㔾", "ふしづくり")], ["kneeling person, stamp frame"], "ふし", 26),
    Radical("厂", [], ["cliff"], "がんだれ", 27),
    Radical("厶", [], ["private"], "む", 28),
    Radical("又", [], ["again"], "また", 29),
    Radical("口", [], ["mouth"], "くち", 30),
    Radical("囗", [], ["enclosure"], "くにがまえ", 31),
    Radical("土", [], ["earth"], "つち", 32),
    Radical("士", [], ["scholar"], "さむらい", 33),
    Radical("夂", [], ["go"], "のまた", 34),
    Radical("夊", [], ["go slowly"], "なつあし", 35),
    Radical("夕", [], ["evening"], "ゆう", 36),
    Radical("大", [], ["big"], "だい", 37),
    Radical("女", [], ["woman"], "おんな", 38),
    Radical("子", [], ["child"], "こ", 39),
    Radical("宀", [], ["roof"], "うかんむり", 40),
    Radical("寸", [], ["inch"], "すん", 41),
    Radical("小", [Variant("⺌", "しょうかんむり"), Variant("⺍", "つかんむり")], ["small"], "しょう", 42),
    Radical("尢", [Variant("尣", "だいのまげあし")], ["crooked leg"], "だいのまげあし", 43),
    Radical("尸", [], ["corpse"], "しかばね", 44),
    Radical("屮", [], ["sprout"], "くさのめ", 45),
    Radical("山", [], ["mountain"], "やま", 46),
    Radical("巛", [Variant("川", "さんぼんがわ")], ["river"], "まがりがわ", 47),
    Radical("工", [], ["work"], "たくみ", 48),
    Radical("己", [], ["oneself"], "おのれ", 49),
    Radical("巾", [], ["cloth"], "はば", 50),
    Radical("干", [], ["dry"], "かん", 51),
    Radical("幺", [], ["short thread"], "いとがしら", 52),
    Radical("广", [], ["dotted cliff"], "まだれ", 53),
    Radical("廴", [], ["long stride"], "えんにょう", 54),
    Radical("廾", [], ["arch"], "にじゅうあし", 55),
    Radical("弋", [], ["shoot"], "いぐるみ", 56),
    Radical("弓", [], ["bow"], "ゆみ", 57),
    Radical("彐", [Variant("彑", "けいがしら")], ["claw", "snout"], "よこため", 58),
    Radical("彡", [], ["hair"], "さんづくり", 59),
    Radical("彳", [], ["step"], "ぎょうにんべん", 60),
    Radical("心", [Variant("忄", "りっしんべん"), Variant("⺗", "したごころ")], ["heart"], "こころ", 61),
    Radical("戈", [], ["spear"], "ほこ", 62),
    Radical("戶", [Variant("户", "とだれ"), Variant("戸", "と")], ["door"], "とだれ", 63),
    Radical("手", [Variant("扌", "てへん"), Variant("龵", "て")], ["hand"], "て", 64),
    Radical("支", [], ["branch"], "しぶん", 65),
    Radical("攴", [Variant("攵", "ぼくづくり")], ["rap", "tap"], "ぼくづくり", 66),
    Radical("文", [], ["letters"], "ぶん", 67),
    Radical("斗", [], ["ladle"], "ますづくり", 68),
    Radical("斤", [], ["axe"], "おのづくり", 69),
    Radical("方", [], ["square"], "ほう", 70),
    Radical("无", [Variant("旡", "むにょう")], ["not", "already"], "むにょう", 71),
    Radical("日", [], ["sun"], "ひ", 72),
    Radical("曰", [], ["say"], "ひらび", 73),
    Radical("月", [], ["moon"], "つき", 74),
    Radical("木", [], ["tree"], "き", 75),
    Radical("欠", [], ["lack"], "あくび", 76),
    Radical("止", [], ["stop"], "とめる", 77),
    Radical("歹", [Variant("歺", "がつへん")], ["death"], "がつへん", 78),
    Radical("殳", [], ["weapon"], "るまた", 79),
    Radical("毋", [Variant("母", "なかて")], ["mother"], "なかて", 80),
    Radical("比", [], ["compare"], "くらべる", 81),
    Radical("毛", [], ["fur"], "け", 82),
    Radical("氏", [], ["clan"], "うじ", 83),
    Radical("气", [], ["steam", "air"], "きがまえ", 84),
    Radical("水", [Variant("氵", "さんずい"), Variant("氺", "したみず")], ["water"], "みず", 85),
    Radical("火", [Variant("灬", "れっか")], ["fire"], "ひ", 86),
    Radical("爪", [Variant("爫", "つめかんむり")], ["claw"], "つめ", 87),
    Radical("父", [], ["father"], "ちち", 88),
    Radical("爻", [], ["mix"], "まじわり", 89),
    Radical("爿", [Variant("丬", "しょうへん")], ["split wood"], "しょうへん", 90),
    Radical("片", [], ["slice"], "かた", 91),
    Radical("牙", [], ["fang"], "きば", 92),
    Radical("牛", [Variant("牜", "うしへん"), Variant("⺧", "うし")], ["cow"], "うし", 93),
    Radical("犬", [Variant("犭", "けものへん")], ["dog"], "いぬ", 94),
    Radical("玄", [], ["profound"], "げん", 95),
    Radical("玉", [Variant("王", "おうへん"), Variant("玊", "きずたま")], ["jade"], "たま", 96),
    Radical("瓜", [], ["melon"], "うり", 97),
    Radical("瓦", [], ["tile"], "かわら", 98),
    Radical("甘", [], ["sweet"], "あまい", 99),
    Radical("生", [], ["life"], "うまれる", 100),
    Radical("用", [], ["use"], "もちいる", 101),
    Radical("田", [], ["field"], "た", 102),
    Radical("疋", [Variant("⺪", "ひきへん")], ["bolt of cloth"], "ひき", 103),
    Radical("疒", [], ["sickness"], "やまいだれ", 104),
    Radical("癶", [], ["footsteps"], "はつがしら", 105),
    Radical("白", [], ["white"], "しろ", 106),
    Radical("皮", [], ["skin"], "かわ", 107),
    Radical("皿", [], ["dish"], "さら", 108),
    Radical("目", [Variant("⺫", "よこめ")], ["eye"], "め", 109),
    Radical("矛", [], ["spear"], "ほこ", 110),
    Radical("矢", [], ["arrow"], "や", 111),
    Radical("石", [], ["stone"], "いし", 112),
    Radical("示", [Variant("礻", "しめすへん")], ["sacred"], "しめす", 113),
    Radical("禸", [], ["footprint"], "じゅうのあし", 114),
    Radical("禾", [], ["grain"], "のぎへん", 115),
    Radical("穴", [], ["cave"], "あな", 116),
    Radical("立", [], ["(to) stand"], "たつ", 117),
    Radical("竹", [Variant("⺮", "たけかんむり")], ["bamboo"], "たけ", 118),
    Radical("米", [], ["rice"], "こめ", 119),
    Radical("糸", [Variant("糹", "いとへん")], ["thread"], "いと", 120),
    Radical("缶", [], ["jar"], "かん", 121),
    Radical("网", [Variant("⺲", "あみがしら"), Variant("罓", "あみがしら"), Variant("⺳", "あみがしら")], ["net"], "あみがしら", 122),
    Radical("羊", [Variant("⺶", "ひつじ"), Variant("⺷", "ひつじ")], ["sheep"], "ひつじ", 123),
    Radical("羽", [], ["feather"], "はね", 124),
    Radical("老", [Variant("耂", "おいかんむり")], ["old"], "おいかんむり", 125),
    Radical("而", [], ["and"], "しかして", 126),
    Radical("耒", [], ["plow"], "らいすき", 127),
    Radical("耳", [], ["ear"], "みみ", 128),
    Radical("聿", [Variant("⺺", "ふでづくり"), Variant("⺻", "ふでづくり")], ["brush"], "ふでづくり", 129),
    Radical("肉", [Variant("⺼", "にくづき")], ["meat"], "にく", 130),
    Radical("臣", [], ["minister"], "しん", 131),
    Radical("自", [], ["self"], "みずから", 132),
    Radical("至", [], ["arrive"], "いたる", 133),
    Radical("臼", [], ["mortar"], "うす", 134),
    Radical("舌", [], ["tongue"], "した", 135),
    Radical("舛", [], ["oppose"], "まいあし", 136),
    Radical("舟", [], ["boat"], "ふね", 137),
    Radical("艮", [], ["stopping"], "こんづくり", 138),
    Radical("色", [], ["color"], "いろ", 139),
    Radical("艸", [Variant("⺿", "くさかんむり")], ["grass"], "くさ", 140),
    Radical("虍", [], ["tiger"], "とらかんむり", 141),
    Radical("虫", [], ["insect"], "むし", 142),
    Radical("血", [], ["blood"], "ち", 143),
    Radical("行", [], ["going"], "ぎょうがまえ", 144),
    Radical("衣", [Variant("⻂", "ころもへん")], ["clothes"], "ころも", 145),
    Radical("襾", [Variant("西", "おおいかんむり"), Variant("覀", "おおいかんむり")], ["cover"], "おおいかんむり", 146),
    Radical("見", [], ["see"], "みる", 147),
    Radical("角", [Variant("⻇", "つのへん")], ["horn (of an animal)"], "つの", 148),
    Radical("言", [Variant("訁", "ごんべん")], ["speech"], "げん", 149),
    Radical("谷", [], ["valley"], "たに", 150),
    Radical("豆", [], ["bean"], "まめ", 151),
    Radical("豕", [], ["pig"], "いのこ", 152),
    Radical("豸", [], ["badger"], "むじなへん", 153),
    Radical("貝", [], ["shell"], "かい", 154),
    Radical("赤", [], ["red"], "あか", 155),
    Radical("走", [], ["run"], "はしる", 156),
    Radical("足", [Variant("⻊", "あしへん")], ["foot"], "あし", 157),
    Radical("身", [], ["body"], "み", 158),
    Radical("車", [], ["cart"], "くるま", 159),
    Radical("辛", [], ["spicy"], "からい", 160),
    Radical("辰", [], ["Zodiac dragon"], "たつ", 161),
    Radical("辵", [Variant("⻌", "しんにょう"), Variant("⻍", "しんにょう"), Variant("⻎", "しんにょう")], ["walk"], "しんにょう", 162),
    Radical("邑", [Variant("⻏", "おおざと")], ["city"], "むら", 163),
    Radical("酉", [], ["wine vessel"], "さけのとり", 164),
    Radical("釆", [], ["distinguish"], "のごめ", 165),
    Radical("里", [], ["village"], "さと", 166),
    Radical("金", [Variant("釒", "かねへん")], ["gold"], "かねへん", 167),
    Radical("長", [Variant("镸", "かみのながいひと")], ["long"], "ながい", 168),
    Radical("門", [], ["gate"], "もんがまえ", 169),
    Radical("阜", [Variant("⻖", "こざとへん")], ["hill"], "おか", 170),
    Radical("隶", [], ["capture"], "れいづくり", 171),
    Radical("隹", [], ["small bird"], "ふるとり", 172),
    Radical("雨", [], ["rain"], "あめ", 173),
    Radical("靑", [Variant("青", "あお")], ["blue", "green"], "あお", 174),
    Radical("非", [], ["wrong"], "あらず", 175),
    Radical("面", [Variant("靣", "めん")], ["face"], "めん", 176),
    Radical("革", [], ["leather"], "つくりがわ", 177),
    Radical("韋", [], ["tanned leather"], "なめしがわ", 178),
    Radical("韭", [], ["leek"], "にら", 179),
    Radical("音", [], ["sound"], "おと", 180),
    Radical("頁", [], ["page", "head"], "おおがい", 181),
    Radical("風", [], ["wind"], "かぜ", 182),
    Radical("飛", [], ["(to) fly"], "とぶ", 183),
    Radical("食", [Variant("飠", "しょくへん")], ["eat"], "しょく", 184),
    Radical("首", [], ["head"], "くび", 185),
    Radical("香", [], ["fragrant"], "かおり", 186),
    Radical("馬", [], ["horse"], "うま", 187),
    Radical("骨", [], ["bone"], "ほね", 188),
    Radical("高", [Variant("髙", "はしごだか")], ["tall"], "たかい", 189),
    Radical("髟", [], ["long hair"], "かみがしら", 190),
    Radical("鬥", [], ["fight"], "たたかいがまえ", 191),
    Radical("鬯", [], ["sacrificial wine"], "においざけ", 192),
    Radical("鬲", [], ["cooking cauldron"], "れき", 193),
    Radical("鬼", [], ["demon"], "おに", 194),
    Radical("魚", [], ["fish"], "さかな", 195),
    Radical("鳥", [], ["bird"], "とり", 196),
    Radical("鹵", [], ["salt"], "ろ", 197),
    Radical("鹿", [], ["deer"], "しか", 198),
    Radical("麦", [Variant("麦", "むぎ")], ["wheat"], "むぎ", 199),
    Radical("麻", [], ["hemp"], "あさ", 200),
    Radical("黃", [], ["yellow"], "き", 201),
    Radical("黍", [], ["millet"], "きび", 202),
    Radical("黑", [], ["black"], "くろ", 203),
    Radical("黹", [], ["embroidery"], "ぬいとり", 204),
    Radical("黽", [], ["frog"], "あおがえる", 205),
    Radical("鼎", [], ["royal cauldron"], "かなえ", 206),
    Radical("鼓", [], ["drum"], "つづみ", 207),
    Radical("鼠", [], ["rat"], "ねずみ", 208),
    Radical("鼻", [], ["nose"], "はな", 209),
    Radical("齊", [Variant("斉", "せい")], ["equal"], "せい", 210),
    Radical("歯", [Variant("齒", "は")], ["tooth"], "は", 211),
    Radical("龍", [], ["dragon"], "りゅう", 212),
    Radical("龜", [], ["turtle"], "かめ", 213),
    Radical("龠", [], ["flute"], "やく", 214),
]

@dataclass(frozen=True, order=True)
class Kanji:
    literal: str
    """The character itself, such as 猫."""
    radical: int
    """The Kangxi radical number. Values are in {1, `NUM_KANGXI_RADICALS`}."""
    elements: list[str]
    """A list of one or more graphical elements the literal is comprised of."""
    primary_onyomi: list[str] = field(default_factory=list)
    other_onyomi: list[str] = field(default_factory=list)
    primary_kunyomi: list[str] = field(default_factory=list)
    other_kunyomi: list[str] = field(default_factory=list)
    meanings: list[str] = field(default_factory=list)
    examples: list[str] = field(default_factory=list)
    frequency: Optional[int] = None
    grade: int = 0
    """The grade taught in school; see `VALID_GRADES` for valid values."""

@dataclass(frozen=True, order=True)
class Kanjidic2Version:
    file_version: int
    db_version: str
    create_date: str

def get_kanjidic2_version(root: ET.Element) -> Kanjidic2Version:
    header = root.find("header")
    assert header is not None, "missing header; are you using a valid kanjidic2 file?"
    
    def get_text(tag: str) -> Optional[str]:
        elem = header.find(tag)
        assert elem is not None and elem.text, "missing version info; are you using a valid kanjidic2 file?"
        return elem.text.strip()
    
    return Kanjidic2Version(
        file_version=int(get_text("file_version")),
        db_version=get_text("database_version"),
        create_date=get_text("date_of_creation"),
    )

def extract_jouyou_kanji(root: ET.Element, elements: dict[str, list[str]], mext_data: dict[str, dict]) -> list[Kanji]:
    """
    Params:
    - root: The root of a parsed kanjidic2 XML database.
    - elements: A map of kanji literals to lists of graphical elements the kanji
      is comprised of.

    Returns:
    A list of parsed kanji. A kanji is assumed to be in the jouyou set if it has
    a valid value for `Kanji.grade`. Only kanji with valid grade values are
    returned. The caller needs to guarantee that `NUM_JOUYOU_KANJI` were parsed.
    """
    jouyou: list[dict] = []

    for char_elem in root.findall("character"):
        literal_elem = char_elem.find("literal")
        if literal_elem is None or not literal_elem.text:
            continue
        character = literal_elem.text.strip()

        # Filter on the grade.
        misc = char_elem.find("misc")
        if misc is None:
            continue

        grade_elem = misc.find("grade")
        if grade_elem is None:
            continue
        try:
            grade = int(grade_elem.text.strip())
        except (ValueError, TypeError):
            continue

        if grade not in VALID_GRADES:
            continue

        mext_kanji_data = mext_data[character]
        assert mext_kanji_data is not None, f"No MEXT data for {character}"

        # Extract frequency.
        freq_elem = misc.find("freq")
        frequency: Optional[int] = int(freq_elem.text.strip()) if freq_elem is not None and freq_elem.text else None

        # Extract radical.
        radical_elem = char_elem.find("radical")
        assert radical_elem is not None
        classical = radical_elem.find("./rad_value[@rad_type='classical']")
        assert classical is not None and classical.text
        radical_num = int(classical.text.strip())
        assert 0 < radical_num <= NUM_KANGXI_RADICALS

        # Extract readings and meanings.
        other_onyomi: list[str] = []
        other_kunyomi: list[str] = []
        meanings: list[str] = []
        reading_meaning = char_elem.find("reading_meaning")
        if reading_meaning is not None:
            for rmgroup in reading_meaning.findall("rmgroup"):
                for reading in rmgroup.findall("reading"):
                    # Filter the readings. Readings take three forms. Consider this
                    # subset of readings for "連":
                    #   onyomi: "レン"
                    #   kunyomi: "つら.なる", "つら.ねる", "-づ.れ"
                    # We want to keep readings formatted as shown in the onyomi (that
                    # is, readings with no punctuation) as-is. We ignore readings
                    # containing `-` since we consider those to be special
                    # transformations for compound words, perhaps with rendaku.
                    # (Readings with the "-" elsewhere, such as "いな-", for example
                    # for "稲", also exist.) We split the readings that have "." on the
                    # "." and take the first part, assuming the second is furigana. We
                    # also skip duplicate readings.
                    def filter_reading(r: str) -> str: # Return value can be empty.
                        if "-" in r:
                            return ""
                        elif "." in r:
                            return r.split(".")[0]
                        return r

                    rtype = reading.get("r_type")
                    if rtype == "ja_on" and reading.text:
                        filtered_reading = filter_reading(reading.text.strip())
                        if filtered_reading and \
                           filtered_reading not in other_onyomi and \
                           filtered_reading not in mext_kanji_data["onyomi"]:
                            other_onyomi.append(filtered_reading)
                    elif rtype == "ja_kun" and reading.text:
                        filtered_reading = filter_reading(reading.text.strip())
                        if filtered_reading and \
                           filtered_reading not in other_kunyomi and \
                           filtered_reading not in mext_kanji_data["kunyomi"]:
                            other_kunyomi.append(filtered_reading)

                for meaning_elem in rmgroup.findall("meaning"):
                    if meaning_elem.text:
                        m_lang = meaning_elem.get("m_lang")
                        if m_lang is None or m_lang == "en": # Default is English.
                            # Some meanings indicate being one part of a
                            # compound word via a hyphen prefix/suffix. We drop
                            # such punctuation. Some meanings are "-" exactly, so
                            # also need to drop those entirely.
                            normalized_meaning = meaning_elem.text.strip().strip("-")
                            if normalized_meaning:
                                meanings.append(normalized_meaning)

        assert len(mext_kanji_data["onyomi"]) or len(other_onyomi) or \
               len(mext_kanji_data["kunyomi"]) or len(other_kunyomi)
        assert len(meanings)

        kanji_elements = elements[character]
        assert len(kanji_elements), "expected jouyou kanji to have graphical elements"

        kanji = Kanji(
            literal=character,
            radical=radical_num,
            elements=kanji_elements,
            primary_onyomi=mext_kanji_data["onyomi"],
            other_onyomi=other_onyomi,
            primary_kunyomi=mext_kanji_data["kunyomi"],
            other_kunyomi=other_kunyomi,
            meanings=meanings,
            examples=mext_kanji_data["examples"],
            frequency=frequency,
            grade=grade
        )
        jouyou.append(kanji)

    return jouyou

def extract_kradfile(kradfile_lines: list[str]) -> dict[str, list[str]]:
    # Lines in the kradfile contents starting with `#` are comments.
    elements = {}
    for line in kradfile_lines:
        if line.startswith("#"):
            continue
        parts = line.split(":")
        literal = parts[0].strip()
        components = parts[1].strip().split()
        elements[literal] = components
    return elements

def get_svg(literal: str, svgdir_path: str) -> str:
    """
    Returns:
    A string containing the raw SVG XML with comments stripped to save on
    file size. Embedded view boxes are also padded with 10 px on each side to
    avoid clipping issues when scaled in the browser. Path (not number) stroke
    color is set to `currentColor` to allow end-user CSS to control the
    coloring.
    """
    code = f"{ord(literal):05x}"
    svg_filename = Path(svgdir_path) / f"{code}.svg"

    with open(svg_filename, "r", encoding="utf-8") as f:
        content = f.read()

    # Strip comment.
    content = re.sub(r'\s*<!--.*?-->\s*', '', content, flags=re.DOTALL)

    # Replace stroke coloring.
    content = content.replace("stroke:#000000", "stroke:currentColor")

    # Pad view box.
    def add_padding(match: re.Match) -> str:
        viewbox = match.group(1)
        parts = viewbox.strip().split()
        if len(parts) != 4:
            return match.group(0)

        min_x = int(parts[0])
        min_y = int(parts[1])
        width = int(parts[2])
        height = int(parts[3])
        padding_px = 10;

        new_min_x = min_x - padding_px
        new_min_y = min_y - padding_px
        new_width = width + padding_px * 2
        new_height = height + padding_px * 2

        return f'viewBox="{new_min_x} {new_min_y} {new_width} {new_height}"'

    content = re.sub(r'viewBox=["\']([^"\']*)["\']', add_padding, content)

    return content.strip()

def dataclass_fields_and_types_to_str(dataclass_type: type) -> str:
    string = ""
    for field in fields(dataclass_type):
        if string:
            string += "\n"

        # Check if the type is a generic (like list[...] or Dict[...])
        origin = get_origin(field.type)
        if origin is not None:
            args = get_args(field.type)
            if args:
                # Extract the clean name of the inner dataclass/type.
                inner_type = args[0]
                inner_name = getattr(inner_type, "__name__", str(inner_type))

                # Extract the clean name of the container (ex: 'list').
                origin_name = getattr(origin, "__name__", str(origin))
                the_type = f"{origin_name}[{inner_name}]"
            else:
                the_type = str(field.type)
        else:
            # Fallback for standard non-generic types (int, str, Dataclass, etc.).
            the_type = getattr(field.type, "__name__", str(field.type))

        string += f"{field.name}: {the_type}"
    return string

__doc__ = f"""
Emits the following JSON files:

- '{JOUYOU_KANJI_JSON_FILENAME}': the jouyou kanji database
- '{JOUYOU_KANJI_SVGS_JSON_FILENAME}': SVG stroke diagrams for the jouyou kanji
- '{KANGXI_RADICALS_JSON_FILENAME}': the Kangxi radical database

Files are emitted in the current working directory or a user-designated output
directory.

There are {NUM_JOUYOU_KANJI} jouyou kanji. The format of the jouyou kanji
database is `array[Kanji]`, where the structure of `Kanji` is:

```
{dataclass_fields_and_types_to_str(Kanji)}
```

The SVG stroke diagram file is formatted as an object containing
`kanji_literal: svg_data` properties, where `svg_data` is a string containing
the SVG encoded as base64.

There are {NUM_KANGXI_RADICALS} Kangxi radicals. The format of the radical
database is `array[Radical]`, where the structure of `Radical` is:

```
{dataclass_fields_and_types_to_str(Radical)}
```
"""

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("kanjidic2", help="path to the kanjidic2 XML file")
    p.add_argument("kanjivg", help="path to KanjiVG SVG files")
    p.add_argument("kradfile", help="path to kradfile-u")
    p.add_argument("mext_data", help="path to extracted MEXT jouyou data JSON file")
    p.add_argument("--output-to", help="directory to write output files to")
    args = p.parse_args()

    try:
        tree = ET.parse(args.kanjidic2)
    except ET.ParseError as e:
        print(f"invalid XML in {xml_path}: {e}", file=sys.stderr)
        sys.exit(1)
    except FileNotFoundError:
        print(f"no such file: {xml_path}", file=sys.stderr)
        sys.exit(1)
    root = tree.getroot()

    version = get_kanjidic2_version(root)
    if version.file_version != SUPPORTED_KANJIDIC2_FILE_VERSION:
        print(f"kanjidic2 file has file version {version.file_version}, but this tool requires {SUPPORTED_KANJIDIC2_FILE_VERSION}",
              file=sys.stderr)
        sys.exit(1)
    print(f"parsing kanjidic2: {version}", file=sys.stderr)

    output_base_path = Path(args.output_to) if args.output_to else Path("./")

    # Prepare kanji elements from kradfile.
    with open(args.kradfile, "r") as f:
        lines = f.readlines()
        elements = extract_kradfile(lines)
    assert len(elements), "did not expect the map of graphical elements to be empty"

    # Parse MEXT data.
    with open(args.mext_data, "r") as f:
        mext_list = json.load(f)
    assert len(mext_list) == NUM_JOUYOU_KANJI, f"MEXT data does not have {NUM_JOUYOU_KANJI}"
    mext_data = {e["kanji"]: e for e in mext_list}

    # Parse and dump kanji.
    jouyou = extract_jouyou_kanji(root, elements, mext_data)
    assert len(jouyou) == NUM_JOUYOU_KANJI, f"expected {NUM_JOUYOU_KANJI} results but only parsed {len(data)}"
    jouyou_dicts = [asdict(kanji) for kanji in jouyou]
    output_path = output_base_path / JOUYOU_KANJI_JSON_FILENAME
    with open(output_path, "w") as f:
        json.dump(jouyou_dicts, f, ensure_ascii=False, indent=2)

    # Parse and dump SVGS.
    svgs = {}
    for kanji in jouyou:
        svgs[kanji.literal] = get_svg(kanji.literal, args.kanjivg)
    output_path = output_base_path / JOUYOU_KANJI_SVGS_JSON_FILENAME
    with open(output_path, "w") as f:
        json.dump(svgs, f, ensure_ascii=False, indent=2)

    # Dump radicals.
    assert len(KANGXI_RADICALS) == NUM_KANGXI_RADICALS
    radicals = [asdict(radical) for radical in KANGXI_RADICALS]
    output_path = output_base_path / KANGXI_RADICALS_JSON_FILENAME
    with open(output_path, "w") as f:
        json.dump(radicals, f, ensure_ascii=False, indent=2)

if __name__ == "__main__":
    main()
