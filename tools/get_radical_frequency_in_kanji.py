# __doc__ is defined above `main`.

import argparse
import json
import sys
from collections import defaultdict
from dataclasses import dataclass, asdict, fields

JOUYOU_KANJI_JSON_FILENAME = "./dbs/jouyou_kanji.json"
KANGXI_RADICALS_JSON_FILENAME = "./dbs/kangxi_radicals.json"
NUM_JOUYOU_KANJI = 2136
NUM_KANGXI_RADICALS = 214

__doc__ = f"""
Counts the number of times each Kangxi radical is used as a root in the jouyou
kanji. Prints the counts to stdout as `radical: count`, 1 line per radical.

Expects kanji and radical JSON databases at the following location relative to
the current working directory:

- {JOUYOU_KANJI_JSON_FILENAME}
- {KANGXI_RADICALS_JSON_FILENAME}
"""

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args = p.parse_args()

    try:
        with open(JOUYOU_KANJI_JSON_FILENAME, "r") as f:
            jouyou = json.load(f)
        with open(KANGXI_RADICALS_JSON_FILENAME, "r") as f:
            radicals = json.load(f)
    except FileNotFoundError:
        print("missing jouyou or radical database; did you generate the databases?", file=sys.stderr)

    frequency = defaultdict(int)
    for kanji in jouyou:
        radical_num = kanji["radical"]
        assert 0 < radical_num <= NUM_KANGXI_RADICALS
        frequency[radicals[radical_num - 1]["glyph"]] += 1
    assert sum(frequency.values()) == NUM_JOUYOU_KANJI, f"failed to account for exactly {NUM_JOUYOU_KANJI} kanji"

    sorted_frequency = dict(sorted(frequency.items(), key=lambda i: i[1], reverse=True))
    for k, v in sorted_frequency.items():
        print(f"{k}: {v}")

if __name__ == "__main__":
    main()
