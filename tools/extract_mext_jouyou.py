# __doc__ is written directly above `main`.

import argparse
import csv
import json
import pdfplumber
import re
import sys
from collections import defaultdict
from typing import Any, TypedDict

JSON_OUTPUT_NAME = "jouyou_kanji.json"


class KanjiEntry(TypedDict):
    """Structured kanji record extracted from a single entry in the MEXT PDF."""
    kanji: str
    onyomi: list[str]
    kunyomi: list[str]
    examples: list[str]


def is_kanji_char(c: str) -> bool:
    """
    Returns True if `c` is a CJK Unified Ideograph (U+4E00..U+9FFF, which
    covers all jouyou kanji) or one of the special ideographic symbols
    (`々`, `〇`, `〆`) used in Japanese text.

    Args:
        c: A single character to test.

    Returns:
        True if `c` is considered a kanji character; False otherwise.
    """
    return "\u4e00" <= c <= "\u9fff" or c in "々〇〆"


def clean_kanji(text: str) -> str | None:
    """
    Returns the first kanji character found in `text`, or None if `text`
    contains no kanji characters.

    Args:
        text: Raw token text from the PDF's kanji column (which may include
            parenthetical traditional/variant forms such as `亜（亞）`).

    Returns:
        The first matching kanji character, or None if none is present.
    """
    for c in text:
        if is_kanji_char(c):
            return c
    return None


def is_katakana(text: str) -> bool:
    """
    Returns True if `text` consists solely of full-width katakana (`ァ`..`ヶ`)
    and/or the prolonged sound mark (`ー`). In the MEXT PDF, onyomi readings
    are written in katakana.

    Args:
        text: Candidate reading token.

    Returns:
        True if `text` is a non-empty katakana string; False otherwise.
    """
    return bool(re.match(r"^[ァ-ヶー]+$", text))


def is_hiragana(text: str) -> bool:
    """
    Returns True if `text` consists solely of hiragana (`ぁ`..`ん`). In the
    MEXT PDF, kunyomi readings are written in hiragana.

    Args:
        text: Candidate reading token.

    Returns:
        True if `text` is a non-empty hiragana string; False otherwise.
    """
    return bool(re.match(r"^[ぁ-ん]+$", text))


def is_footer(text: str) -> bool:
    """
    Returns True if `text` looks like page-footer or InDesign print-proof
    metadata in the 2010 MEXT PDF rather than example-word content.

    Args:
        text: Stripped token text from the examples column.

    Returns:
        True if `text` is empty or matches known footer patterns; False
        otherwise.
    """
    if not text:
        return True
    # Matches InDesign print-proof timestamps (e.g., `2010/...`), `.indd`
    # source filenames, and the `本表NN` main-table page slug.
    if re.search(r"20\d{2}/|indd|本表NN", text):
        return True
    # Matches standalone page numbers and `HH:MM` timestamps.
    if re.match(r"^[0-9:\s]+$", text):
        return True
    return False


def extract(pdf_path: str) -> list[KanjiEntry]:
    """
    Parses the 2010 MEXT Jouyou Kanji PDF (`joyokanjihyo_20101130.pdf`) using
    page-range and x/y coordinate heuristics specific to that PDF's table
    layout, extracting each kanji along with its onyomi, kunyomi, and example
    words.

    Args:
        pdf_path: Path to the local MEXT jouyou kanji specification PDF.

    Returns:
        A list of `KanjiEntry` dictionaries in document order. Output is
        heuristic and requires manual curation.
    """
    entries: list[KanjiEntry] = []
    current: KanjiEntry | None = None
    seen: set[str] = set()

    with pdfplumber.open(pdf_path) as pdf:
        # The main jouyou kanji table (本表) spans 1-indexed pages 11..162
        # (0-indexed 10..161); earlier pages are front matter and later pages
        # are the appendix (付表).
        for page_num in range(10, min(162, len(pdf.pages))):
            page = pdf.pages[page_num]
            # Use tight 2pt tolerances so glyphs within the same word stay
            # joined without merging adjacent table columns.
            words: list[dict[str, Any]] = page.extract_words(x_tolerance=2, y_tolerance=2)
            if not words:
                continue

            # Group extracted word boxes into horizontal lines by rounding
            # their vertical `top` coordinate (in PDF points) to the nearest
            # integer.
            lines: defaultdict[int, list[dict[str, Any]]] = defaultdict(list)
            for w in words:
                lines[round(w["top"])].append(w)

            # Walk lines top-to-bottom and words left-to-right within each line.
            for top in sorted(lines.keys()):
                line_words = sorted(lines[top], key=lambda w: w["x0"])
                if not line_words:
                    continue

                leftmost = line_words[0]
                # x0 in (90, 150) PDF points corresponds to the leftmost Kanji
                # (漢字) column in the MEXT table layout. A kanji-starting token
                # here marks the beginning of a new kanji entry.
                if 90 < leftmost["x0"] < 150 and leftmost["text"] and is_kanji_char(leftmost["text"][0]):
                    kanji = clean_kanji(leftmost["text"])
                    # Skip duplicates and tokens longer than 5 chars (real kanji
                    # cells hold only the kanji plus at most a short parenthetical
                    # traditional form like `亜（亞）`; longer tokens are prose or
                    # headers).
                    if not kanji or kanji in seen or len(leftmost["text"]) > 5:
                        continue
                    if current:
                        entries.append(current)
                    current = {
                        "kanji": kanji,
                        "onyomi": [],
                        "kunyomi": [],
                        "examples": []
                    }
                    seen.add(kanji)
                    # Process the remaining columns on the kanji's first line.
                    for w in line_words:
                        # x0 in (160, 230) PDF points corresponds to the
                        # Readings (音訓) column.
                        if 160 < w["x0"] < 230:
                            # Strip Japanese punctuation that may abut readings.
                            txt = w["text"].strip("，。・")
                            # Length bounds (<= 6 for onyomi, <= 8 for kunyomi)
                            # filter out prose notes that spill into this band.
                            if is_katakana(txt) and 1 <= len(txt) <= 6 and txt not in current["onyomi"]:
                                current["onyomi"].append(txt)
                            elif is_hiragana(txt) and 1 <= len(txt) <= 8 and txt not in current["kunyomi"]:
                                current["kunyomi"].append(txt)
                        # x0 in [240, 450) PDF points corresponds to the
                        # Examples (例) column (and nearby inline remarks).
                        elif 240 <= w["x0"] < 450:
                            txt = w["text"].strip()
                            if txt and not is_footer(txt):
                                current["examples"].append(txt)
                elif current is not None:
                    # Continuation line belonging to the most recent kanji entry
                    # (additional readings and examples wrapped onto subsequent
                    # lines).
                    for w in line_words:
                        if 160 < w["x0"] < 230:
                            txt = w["text"].strip("，。・")
                            if is_katakana(txt) and 1 <= len(txt) <= 6 and txt not in current["onyomi"]:
                                current["onyomi"].append(txt)
                            elif is_hiragana(txt) and 1 <= len(txt) <= 8 and txt not in current["kunyomi"]:
                                current["kunyomi"].append(txt)
                        elif 240 <= w["x0"] < 450:
                            txt = w["text"].strip()
                            # Also skip short katakana index/cross-reference
                            # markers (1..4 katakana, optionally hyphenated with
                            # full-width `－`, e.g., `ア` or `カーキ`) that appear
                            # on continuation lines.
                            if txt and not is_footer(txt) and not re.match(r"^[ァ-ン]{1,4}(?:－[ァ-ン]+)?$", txt):
                                current["examples"].append(txt)

    if current:
        entries.append(current)
    # Exclude the repeated table-header token `漢字` (reduced to `漢` by
    # `clean_kanji`); the actual jouyou kanji `漢` is restored during manual
    # curation.
    return [e for e in entries if e["kanji"] != "漢"]


__doc__ = f"""
Extract kanji, onyomi, kunyomi, and example words from the official Jouyou Kanji PDF.
See: https://www.bunka.go.jp/kokugo_nihongo/sisaku/joho/joho/kijun/naikaku/pdf/joyokanjihyo_20101130.pdf

This script is specialized for use with the above PDF and is co-authored by Grok and
Gemini 4 Neon.

Outputs: '{JSON_OUTPUT_NAME}' to the current working directory.

The output is not perfect and needs to be hand-curated.
"""


def main():
    """CLI entrypoint: parses arguments, extracts kanji entries, and writes JSON."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("pdf_path", help="Pathname to the MEXT jouyou specification PDF")
    args = parser.parse_args()

    entries = extract(args.pdf_path)
    print(f"Extracted {len(entries)} kanji.")

    with open(JSON_OUTPUT_NAME, "w", encoding="utf-8") as f:
        json.dump(entries, f, ensure_ascii=False, indent=2)

    print(f"Wrote {JSON_OUTPUT_NAME}")


if __name__ == "__main__":
    main()
