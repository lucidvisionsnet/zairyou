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

@dataclass(frozen=True, order=True)
class RadicalWithCount:
    literal: str
    """The radical literal, such as '一'."""
    kangxi_number: int
    """The radical number; valid values are {1, NUM_KANGXI_RADICALS}."""
    root_in_kanji: int
    """The number of kanji featuring this radical as their root."""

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
Counts the number of times each Kangxi radical is used as a root in the jouyou
kanji. Prints the counts to stdout as JSON. The schema is
`array[RadicalWithCount]` where the structure of `RadicalWithCount` is

```
{dataclass_fields_and_types_to_str(RadicalWithCount)}
```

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
        frequency[radical_num - 1] += 1
    assert sum(frequency.values()) == NUM_JOUYOU_KANJI, "failed to account for exactly {NUM_JOUYOU_KANJI} kanji"

    sorted_frequency = sorted(frequency.items(), key=lambda i: i[1], reverse=True)
    radicals_with_counts: list[RadicalWithCount] = []
    for k, v in sorted_frequency:
        radicals_with_counts.append(RadicalWithCount(radicals[k - 1]["glyph"], k, v))

    rwc_dicts = [asdict(rwc) for rwc in radicals_with_counts]
    print(json.dumps(rwc_dicts, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
