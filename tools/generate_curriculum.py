"""
Generate a kanji curriculum by parsing the jouyou kanji JSON database. The
curriculum is output as JSON on stdout.
"""

import json

def main():
    with open("dbs/jouyou_kanji.json", "r") as f:
        kanji = json.load(f)

    def get_group(kanji: dict, level: int) -> list[dict]:
        return [k for k in kanji if k["grade"] == level]

    group_1 = get_group(kanji, 1)
    group_2 = get_group(kanji, 2)
    group_3 = get_group(kanji, 3)
    group_4 = get_group(kanji, 4)
    group_5 = get_group(kanji, 5)
    group_6 = get_group(kanji, 6)
    group_8 = get_group(kanji, 8)

    # Further divide group 8.
    assert(len(group_8) % 6 == 0)
    group_len = len(group_8) // 6
    group_8_1 = group_8[group_len * 0 : group_len * 0 + group_len]
    group_8_2 = group_8[group_len * 1 : group_len * 1 + group_len]
    group_8_3 = group_8[group_len * 2 : group_len * 2 + group_len]
    group_8_4 = group_8[group_len * 3 : group_len * 3 + group_len]
    group_8_5 = group_8[group_len * 4 : group_len * 4 + group_len]
    group_8_6 = group_8[group_len * 5 : group_len * 5 + group_len]

    def sort_by_freq(kanji: list[dict]) -> list[dict]:
        return sorted(kanji, key=lambda k: k["frequency"] if k["frequency"] else 9999)

    def get_literals(kanji: list[dict]) -> str:
        return [k["literal"] for k in kanji]

    curriculum = {
        "group_1":   get_literals(sort_by_freq(group_1)),
        "group_2":   get_literals(sort_by_freq(group_2)),
        "group_3":   get_literals(sort_by_freq(group_3)),
        "group_4":   get_literals(sort_by_freq(group_4)),
        "group_5":   get_literals(sort_by_freq(group_5)),
        "group_6":   get_literals(sort_by_freq(group_6)),
        "group_8_1": get_literals(sort_by_freq(group_8_1)),
        "group_8_2": get_literals(sort_by_freq(group_8_2)),
        "group_8_3": get_literals(sort_by_freq(group_8_3)),
        "group_8_4": get_literals(sort_by_freq(group_8_4)),
        "group_8_5": get_literals(sort_by_freq(group_8_5)),
        "group_8_6": get_literals(sort_by_freq(group_8_6)),
    }

    print(json.dumps(curriculum, indent=2, ensure_ascii=False))

if __name__ == "__main__":
    main()
