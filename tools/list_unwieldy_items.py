# __doc__ is written directly above `main`.

import argparse
import json

JOUYOU_KANJI_JSON_FILENAME = "./dbs/jouyou_kanji.json"

__doc__ = f"""
Lists unwieldy items from a kanji JSON database. An unwieldy item is one that
has more than M meanings or N onyomi or N kunyomi, where M and N are
user-provided.

This script helps identify items that may need manual simplification to help
hone in on the core meaning of an item while learning.

This script expects the kanji JSON database to be located at:
    {JOUYOU_KANJI_JSON_FILENAME}
relative to the current working directory.
"""

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("max_meanings", type=int, help="the number of meanings above which an item is considered unwieldy")
    p.add_argument("max_readings", type=int, help="the number of readings above which an item is considered unwieldy")
    args = p.parse_args()

    with open(JOUYOU_KANJI_JSON_FILENAME, "r") as f:
        kanji = json.load(f)

    meanings_unwieldy = []
    readings_unwieldy = []
    for k in kanji:
        if len(k["meanings"]) > args.max_meanings:
            meanings_unwieldy.append(k["literal"])
        if len(k["onyomi"]) > args.max_readings:
            readings_unwieldy.append(k["literal"])
        if len(k["kunyomi"]) > args.max_readings:
            readings_unwieldy.append(k["literal"])

    print(f"Number of unwieldy items: {len(meanings_unwieldy) + len(readings_unwieldy)}")
    print(f"Items with more than {args.max_meanings} meanings:")
    line_break_at = 30
    for index, m in enumerate(meanings_unwieldy):
        print(f" {m},", end="");
        if (index + 1) % line_break_at == 0:
            print();
    print();
    print(f"Items with more than {args.max_readings} onyomi or kunyomi:")
    for index, m in enumerate(readings_unwieldy):
        print(f" {m},", end="");
        if (index + 1) % line_break_at == 0:
            print();
    print()

if __name__ == "__main__":
    main()
