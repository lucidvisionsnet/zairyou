# __doc__ is written directly above `main`.

import argparse
import json
import random
import requests
import sys
import time
from pathlib import Path

OUTPUT_FILE = "example_sentences.json"
QUERY = "https://massif.la/ja/search?q={}&fmt=json"
# Request header info, for example
# "User-Agent": "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:154.0) Gecko/20100101 Firefox/154.0"
HEADERS = {}
COOLDOWN_SEC = 60 * 5

__doc__ = f"""
Fetch example sentences for user-defined terms from massif.la. Terms must be
formatted as one word per line.

This tool makes calls out to the network. To avoid getting rate limited or
blocked by massif.la, the tool waits 1 + n seconds between requests, where n
is a random number in [0.0, 1.0), regenerated after each fetch. This tool also
waits for 1 minute between every 20 requests.

This tool emits output in {OUTPUT_FILE} in the current directory or directory
of the user's choice.
"""

"""
@return A list of augmented example sentences in the schema returned by massif
        and the HTTP response status code from massif.
"""
def fetch_massif_sentences(query: str) -> tuple[list[dict], int]:
    url = QUERY.format(query)
    augmented_sentences = []
    status_code = -1

    try:
        response = requests.get(url, headers=HEADERS, timeout=10)
        status_code = response.status_code
        if status_code != 200:
            return augmented_sentences, status_code

        data = response.json()
        augmented_sentences = data.get("results", [])


    except Exception as e:
        print(f"Error fetching sentences for '{query}': {e}")

    return augmented_sentences, status_code

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("terms", help="pathname of the file containing terms to get example sentences for")
    p.add_argument("--output-to", help="directory to write output file to")
    args = p.parse_args()

    terms_and_sentences = {}

    with open(args.terms, "r") as f:
        terms = [line.strip() for line in f.readlines()]

    i = 0
    while i < len(terms):
        if i > 0:
            # Courtesy sleep between individual requests so as to not blast the
            # server.
            time.sleep(1.0 + random.random())

        term = terms[i]
        print(f"Fetching sentences for {term}...")

        sentences, status_code = fetch_massif_sentences(term)
        if status_code == 429:
            print(f"Rate limited. Sleeping for {COOLDOWN_SEC} seconds before resuming. Progress: {i + 1}/{len(terms)}")
            time.sleep(COOLDOWN_SEC)
            continue
        elif status_code != 200:
            print(f"Something went wrong; status code: {status_code}; stopping early.")
            break
        terms_and_sentences[term] = sentences
        i += 1

    output_path = Path(args.output_to) if args.output_to else Path("./")
    output_path = output_path / OUTPUT_FILE
    with open(output_path, "w") as f:
        json.dump(terms_and_sentences, f, ensure_ascii=False, indent=2)

if __name__ == "__main__":
    main()
