# __doc__ is written directly above `main`.

import argparse
import csv
import sys
from pathlib import Path

OUTPUT_FILE = "top_n_verbs.txt"
DEFAULT_TOP_NUM = 500

__doc__ = f"""
Extract the N most frequent verbs (default: {DEFAULT_TOP_NUM}) from the BCCWJ1
Short Unit Word (SUW) frequency list. Column names are assumed to be in English.

This tool emits output in {OUTPUT_FILE} in the current directory or directory
of the user's choice. Output contains a single term per line. Terms are listed
by frequency, from more frequent to less frequent.
"""

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("suw_file", help="pathname of the BCCWJ1 Short Unit Word TSV file")
    p.add_argument("--output-to", help="directory to write output file to")
    p.add_argument("--topn", default=DEFAULT_TOP_NUM, type=int,
                        help="The maximum number of verbs to extract")
    args = p.parse_args()

    input_path = Path(args.suw_file)
    if not input_path.exists():
        print(f"Error: {args.suw_file} not found.")
        sys.exit(1)

    verbs = []

    with open(input_path, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for row in reader:
            part_of_speech = row.get("pos") or ""
            if part_of_speech == "動詞-一般":
                lemma = row.get("lemma") or ""
                lexeme_reading = row.get("lForm") or ""
                freq = row.get("frequency") or "0"

                try:
                    freq = int(freq)
                except ValueError:
                    freq = 0

                verbs.append({
                    "lemma": lemma,
                    "reading": lexeme_reading,
                    "freq": freq
                })

    verbs.sort(key=lambda v: v["freq"], reverse=True)
    top_n = args.topn if args.topn else DEFAULT_TOP_NUM
    top_n_verbs = verbs[:top_n]

    output_file = Path(OUTPUT_FILE)
    if args.output_to:
        output_file = Path(args.output_to) / output_file

    with open(output_file, "w", encoding="utf-8", newline="") as f:
        for v in top_n_verbs:
            f.write(f"{v["lemma"]}\n")

if __name__ == "__main__":
    main()
