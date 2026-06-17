# __doc__ is written directly above `main`.

import argparse
import json
import sys
from dataclasses import dataclass, asdict, fields, field
from pathlib import Path
from typing import Optional
from xml.etree import ElementTree as ET

NUM_JOUYOU_KANJI = 2136
NUM_KANGXI_RADICALS = 214
VALID_GRADES = (1, 2, 3, 4, 5, 6, 8)
SUPPORTED_KANJIDIC2_FILE_VERSION = 4
JOUYOU_KANJI_JSON_FILENAME = "jouyou_kanji.json"
KANGXI_RADICALS_JSON_FILENAME = "kangxi_radicals.json"

@dataclass(frozen=True, order=True)
class Radical:
    glyph: str
    variants: list[str] = field(default_factory=list)
    meanings: list[str] = field(default_factory=list)
    number: int = 0
    """The Kangxi radical number. Valid values are {1, `NUM_KANGXI_RADICAL`}."""

KANGXI_RADICALS: list[Radical] = [
    Radical("一", [], ["one", "horizontal"], 1),
    Radical("丨", [], ["line", "vertical"], 2),
    Radical("丶", [], ["dot"], 3),
    Radical("丿", ["乀", "乁"], ["slash", "bend"], 4),
    Radical("乙", ["乚", "乛"], ["second", "hook"], 5),
    Radical("亅", [], ["hook"], 6),
    Radical("二", [], ["two"], 7),
    Radical("亠", [], ["lid", "head"], 8),
    Radical("人", ["亻", "𠆢"], ["person", "man"], 9),
    Radical("儿", [], ["legs", "human"], 10),
    Radical("入", [], ["enter"], 11),
    Radical("八", [], ["eight", "divide"], 12),
    Radical("冂", [], ["enclosure", "upside-down box"], 13),
    Radical("冖", [], ["cover"], 14),
    Radical("冫", [], ["ice"], 15),
    Radical("几", [], ["table", "stool"], 16),
    Radical("凵", [], ["container", "open box"], 17),
    Radical("刀", ["刂"], ["knife", "sword"], 18),
    Radical("力", [], ["power", "force"], 19),
    Radical("勹", [], ["wrap", "bundle"], 20),
    Radical("匕", [], ["spoon", "ladle"], 21),
    Radical("匚", [], ["box", "right open box"], 22),
    Radical("匸", [], ["hiding", "concealment"], 23),
    Radical("十", [], ["ten"], 24),
    Radical("卜", [], ["divination"], 25),
    Radical("卩", [], ["seal", "kneeling person"], 26),
    Radical("厂", ["⺁"], ["cliff", "slope"], 27),
    Radical("厶", [], ["private", "self"], 28),
    Radical("又", [], ["right hand", "again"], 29),
    Radical("口", [], ["mouth", "opening"], 30),
    Radical("囗", [], ["enclosure"], 31),
    Radical("土", [], ["earth", "soil"], 32),
    Radical("士", [], ["scholar", "warrior"], 33),
    Radical("夂", [], ["go slowly", "winter"], 34),
    Radical("夊", [], ["go slowly"], 35),
    Radical("夕", [], ["evening", "sunset"], 36),
    Radical("大", [], ["big", "large"], 37),
    Radical("女", [], ["woman", "female"], 38),
    Radical("子", [], ["child", "son"], 39),
    Radical("宀", [], ["roof", "house"], 40),
    Radical("寸", [], ["inch", "thumb"], 41),
    Radical("小", ["⺌"], ["small"], 42),
    Radical("尢", ["尣"], ["lame", "weak"], 43),
    Radical("尸", [], ["corpse", "body"], 44),
    Radical("屮", [], ["sprout", "shoot"], 45),
    Radical("山", [], ["mountain"], 46),
    Radical("巛", ["川", "巜"], ["river", "stream"], 47),
    Radical("工", [], ["work", "labor"], 48),
    Radical("己", ["已", "巳"], ["self"], 49),
    Radical("巾", [], ["cloth", "towel"], 50),
    Radical("干", [], ["dry", "shield"], 51),
    Radical("幺", [], ["small", "tiny"], 52),
    Radical("广", [], ["house on cliff", "broad"], 53),
    Radical("廴", [], ["long stride"], 54),
    Radical("廾", [], ["two hands", "arch"], 55),
    Radical("弋", [], ["shoot with bow", "dart"], 56),
    Radical("弓", [], ["bow"], 57),
    Radical("彐", ["⺕"], ["snout", "pig head"], 58),
    Radical("彡", [], ["hair", "bristle"], 59),
    Radical("彳", [], ["step", "walk"], 60),
    Radical("心", ["忄", "⺗"], ["heart"], 61),
    Radical("戈", [], ["spear", "halberd"], 62),
    Radical("戶", ["户", "戸"], ["door", "household"], 63),
    Radical("手", ["扌"], ["hand"], 64),
    Radical("支", [], ["branch", "prop"], 65),
    Radical("攴", ["攵"], ["rap", "tap"], 66),
    Radical("文", [], ["literature", "pattern"], 67),
    Radical("斗", [], ["dipper", "measure"], 68),
    Radical("斤", [], ["axe", "catty"], 69),
    Radical("方", [], ["square", "direction"], 70),
    Radical("无", ["旡"], ["not", "negative"], 71),
    Radical("日", [], ["sun", "day"], 72),
    Radical("曰", [], ["say", "speak"], 73),
    Radical("月", [], ["moon", "month"], 74),
    Radical("木", [], ["tree", "wood"], 75),
    Radical("欠", [], ["lack", "yawn"], 76),
    Radical("止", [], ["stop"], 77),
    Radical("歹", ["歺"], ["bad", "evil", "death"], 78),
    Radical("殳", [], ["weapon", "lance"], 79),
    Radical("毋", ["母"], ["do not", "mother"], 80),
    Radical("比", [], ["compare"], 81),
    Radical("毛", [], ["hair", "fur"], 82),
    Radical("氏", [], ["clan", "family"], 83),
    Radical("气", [], ["steam", "breath"], 84),
    Radical("水", ["氵", "氺"], ["water"], 85),
    Radical("火", ["灬"], ["fire"], 86),
    Radical("爪", ["爫"], ["claw", "talon"], 87),
    Radical("父", [], ["father"], 88),
    Radical("爻", [], ["lines on a trigram"], 89),
    Radical("爿", ["丬"], ["split wood", "half piece"], 90),
    Radical("片", [], ["slice", "fragment"], 91),
    Radical("牙", [], ["tooth", "tusk"], 92),
    Radical("牛", ["牜"], ["cow", "ox"], 93),
    Radical("犬", ["犭"], ["dog"], 94),
    Radical("玄", [], ["profound", "dark"], 95),
    Radical("玉", ["王"], ["jade", "king"], 96),
    Radical("瓜", [], ["melon"], 97),
    Radical("瓦", [], ["tile"], 98),
    Radical("甘", [], ["sweet"], 99),
    Radical("生", [], ["life", "birth"], 100),
    Radical("用", [], ["use"], 101),
    Radical("田", [], ["field"], 102),
    Radical("疋", ["⺪"], ["bolt of cloth", "foot"], 103),
    Radical("疒", [], ["sickness", "disease"], 104),
    Radical("癶", [], ["footsteps", "dotted tent"], 105),
    Radical("白", [], ["white"], 106),
    Radical("皮", [], ["skin", "leather"], 107),
    Radical("皿", [], ["dish", "plate"], 108),
    Radical("目", [], ["eye"], 109),
    Radical("矛", [], ["spear"], 110),
    Radical("矢", [], ["arrow"], 111),
    Radical("石", [], ["stone"], 112),
    Radical("示", ["礻"], ["spirit", "altar"], 113),
    Radical("禸", [], ["track", "footprint"], 114),
    Radical("禾", [], ["grain", "rice plant"], 115),
    Radical("穴", [], ["cave", "hole"], 116),
    Radical("立", [], ["stand", "erect"], 117),
    Radical("竹", ["⺮"], ["bamboo"], 118),
    Radical("米", [], ["rice"], 119),
    Radical("糸", ["糹", "⺰"], ["silk", "thread"], 120),
    Radical("缶", [], ["jar", "pot"], 121),
    Radical("网", ["罒", "⺲"], ["net"], 122),
    Radical("羊", ["⺶", "⺷"], ["sheep"], 123),
    Radical("羽", [], ["feather", "wing"], 124),
    Radical("老", ["⺹"], ["old", "aged"], 125),
    Radical("而", [], ["and", "beard"], 126),
    Radical("耒", [], ["plow"], 127),
    Radical("耳", [], ["ear"], 128),
    Radical("聿", [], ["writing brush"], 129),
    Radical("肉", ["⺼"], ["flesh", "meat"], 130),
    Radical("臣", [], ["minister", "official"], 131),
    Radical("自", [], ["self"], 132),
    Radical("至", [], ["arrive", "reach"], 133),
    Radical("臼", [], ["mortar"], 134),
    Radical("舌", [], ["tongue"], 135),
    Radical("舛", [], ["oppose", "dance"], 136),
    Radical("舟", [], ["boat"], 137),
    Radical("艮", [], ["stopping", "mountain"], 138),
    Radical("色", [], ["color", "form"], 139),
    Radical("艸", ["艹", "⺿"], ["grass"], 140),
    Radical("虍", [], ["tiger stripes"], 141),
    Radical("虫", [], ["insect", "worm"], 142),
    Radical("血", [], ["blood"], 143),
    Radical("行", [], ["go", "walk"], 144),
    Radical("衣", ["衤"], ["clothing"], 145),
    Radical("襾", ["⺾"], ["cover", "west"], 146),
    Radical("見", ["见"], ["see"], 147),
    Radical("角", [], ["horn", "angle"], 148),
    Radical("言", ["讠"], ["speech", "words"], 149),
    Radical("谷", [], ["valley"], 150),
    Radical("豆", [], ["bean", "vessel"], 151),
    Radical("豕", [], ["pig"], 152),
    Radical("豸", [], ["cat", "beast"], 153),
    Radical("貝", ["贝"], ["shell", "money"], 154),
    Radical("赤", [], ["red"], 155),
    Radical("走", [], ["run", "walk"], 156),
    Radical("足", [], ["foot", "enough"], 157),
    Radical("身", [], ["body"], 158),
    Radical("車", ["车"], ["cart", "vehicle"], 159),
    Radical("辛", [], ["bitter", "spicy"], 160),
    Radical("辰", [], ["morning", "time"], 161),
    Radical("辵", ["辶", "⻌", "⻍"], ["walk", "go"], 162),
    Radical("邑", ["阝"], ["town", "city"], 163),
    Radical("酉", [], ["wine", "tenth earthly branch"], 164),
    Radical("釆", [], ["distinguish", "sort"], 165),
    Radical("里", [], ["village", "mile"], 166),
    Radical("金", ["钅"], ["metal", "gold"], 167),
    Radical("長", ["长"], ["long", "grow"], 168),
    Radical("門", ["门"], ["gate", "door"], 169),
    Radical("阜", ["阝"], ["mound", "dam"], 170),
    Radical("隶", [], ["reach", "slave"], 171),
    Radical("隹", [], ["short-tailed bird"], 172),
    Radical("雨", [], ["rain"], 173),
    Radical("青", [], ["blue", "green"], 174),
    Radical("非", [], ["wrong", "not"], 175),
    Radical("面", [], ["face"], 176),
    Radical("革", [], ["leather", "hide"], 177),
    Radical("韋", ["韦"], ["tanned leather"], 178),
    Radical("韭", [], ["leek"], 179),
    Radical("音", [], ["sound"], 180),
    Radical("頁", ["页"], ["leaf", "page", "head"], 181),
    Radical("風", ["风"], ["wind"], 182),
    Radical("飛", ["飞"], ["fly"], 183),
    Radical("食", ["饣", "飠"], ["eat", "food"], 184),
    Radical("首", [], ["head"], 185),
    Radical("香", [], ["fragrance"], 186),
    Radical("馬", ["马"], ["horse"], 187),
    Radical("骨", [], ["bone"], 188),
    Radical("高", [], ["high", "tall"], 189),
    Radical("髟", [], ["long hair"], 190),
    Radical("鬥", ["斗"], ["fight", "struggle"], 191),
    Radical("鬯", [], ["sacrificial wine"], 192),
    Radical("鬲", [], ["cauldron", "tripod"], 193),
    Radical("鬼", [], ["ghost", "demon"], 194),
    Radical("魚", ["鱼"], ["fish"], 195),
    Radical("鳥", ["鸟"], ["bird"], 196),
    Radical("鹵", ["卤"], ["salt"], 197),
    Radical("鹿", [], ["deer"], 198),
    Radical("麥", ["麦"], ["wheat"], 199),
    Radical("麻", [], ["hemp"], 200),
    Radical("黃", ["黄"], ["yellow"], 201),
    Radical("黍", [], ["millet"], 202),
    Radical("黑", [], ["black"], 203),
    Radical("黹", [], ["embroidery"], 204),
    Radical("黽", ["黾"], ["frog", "amphibian"], 205),
    Radical("鼎", [], ["tripod", "cauldron"], 206),
    Radical("鼓", [], ["drum"], 207),
    Radical("鼠", [], ["rat", "mouse"], 208),
    Radical("鼻", [], ["nose"], 209),
    Radical("齊", ["齐"], ["even", "uniform"], 210),
    Radical("齒", ["齿"], ["tooth"], 211),
    Radical("龍", ["龙"], ["dragon"], 212),
    Radical("龜", ["龟"], ["turtle"], 213),
    Radical("龠", [], ["flute"], 214),
]

@dataclass(frozen=True, order=True)
class Kanji:
    literal: str
    """The character itself, such as 猫."""
    radical: int
    """The Kangxi radical number. Values are in {1, `NUM_KANGXI_RADICALS`}."""
    onyomi: list[str] = field(default_factory=list)
    kunyomi: list[str] = field(default_factory=list)
    meanings: list[str] = field(default_factory=list)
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

def extract_jouyou_kanji(root: ET.Element) -> list[Kanji]:
    """
    Params:
    - root: The root of a parsed kanjidic2 XML database.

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

        # Extract readings.
        onyomi: list[str] = []
        kunyomi: list[str] = []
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
                        if filtered_reading and filtered_reading not in onyomi:
                            onyomi.append(filtered_reading)
                    elif rtype == "ja_kun" and reading.text:
                        filtered_reading = filter_reading(reading.text.strip())
                        if filtered_reading and filtered_reading not in kunyomi:
                            kunyomi.append(filtered_reading)

                for meaning_elem in rmgroup.findall("meaning"):
                    if meaning_elem.text:
                        m_lang = meaning_elem.get("m_lang")
                        if m_lang is None or m_lang == "en": # Default is English.
                            meanings.append(meaning_elem.text.strip())

        assert len(kunyomi) or len(onyomi)
        assert len(meanings)

        kanji = Kanji(
            literal=character,
            radical=radical_num,
            meanings=meanings,
            onyomi=onyomi,
            kunyomi=kunyomi,
            frequency=frequency,
            grade=grade
        )
        jouyou.append(kanji)

    return jouyou

def dataclass_fields_and_types_to_str(dataclass_type: type) -> str:
    string = ""
    for field in fields(dataclass_type):
        if string:
            string += "\n"

        # For non-generic types like `int`, `__name__` is clearest.
        # For generic types like `list[str]`, we rely on `str()`.
        the_type = field.type.__name__
        if hasattr(field.type, "__origin__"):
            the_type = str(field.type)
        string += f"{field.name}: {the_type}"
    return string

__doc__ = f"""
Extracts jouyou kanji from the kanjidic2 database and emits jouyou kanji and
radical databases as JSON files. Files are emitted in the current working
directory.

The {NUM_JOUYOU_KANJI} jouyou kanji are written to `{JOUYOU_KANJI_JSON_FILENAME}`.
The format of the file is `array[Kanji]`, where the structure of `Kanji` is:

```
{dataclass_fields_and_types_to_str(Kanji)}
```

{NUM_KANGXI_RADICALS} Kangxi radicals are written to `{KANGXI_RADICALS_JSON_FILENAME}`.
The format of the file is `array[Radical]`, where the structure of `Radical` is:

```
{dataclass_fields_and_types_to_str(Radical)}
```
"""

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("kanjidic2", help="path to the kanjidic2 XML file")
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

    # Parse and dump kanji.
    jouyou = extract_jouyou_kanji(root)
    assert len(jouyou) == NUM_JOUYOU_KANJI, f"expected {NUM_JOUYOU_KANJI} results but only parsed {len(data)}"
    jouyou_dicts = [asdict(kanji) for kanji in jouyou]
    output_path = Path(args.output_to) / JOUYOU_KANJI_JSON_FILENAME if args.output_to \
                  else JOUYOU_KANJI_JSON_FILENAME
    with open(output_path, "w") as f:
        json.dump(jouyou_dicts, f, ensure_ascii=False, indent=2)

    # Dump radicals.
    assert len(KANGXI_RADICALS) == NUM_KANGXI_RADICALS
    radicals = [asdict(radical) for radical in KANGXI_RADICALS]
    output_path = Path(args.output_to) / KANGXI_RADICALS_JSON_FILENAME if args.output_to \
                  else KANGXI_RADICALS_JSON_FILENAME
    with open(output_path, "w") as f:
        json.dump(radicals, f, ensure_ascii=False, indent=2)

if __name__ == "__main__":
    main()
