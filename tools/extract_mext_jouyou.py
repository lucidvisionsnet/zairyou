"""
Extract kanji, onyomi, kunyomi, and example words from the official Jouyou Kanji PDF.
https://www.bunka.go.jp/kokugo_nihongo/sisaku/joho/joho/kijun/naikaku/pdf/joyokanjihyo_20101130.pdf

Usage: python3 extract_mext_jouyou.py [path/to/joyokanji.pdf]
Outputs: jouyou_kanji.json and jouyou_kanji.csv
"""

import csv
import json
import pdfplumber
import re
import sys
from collections import defaultdict

def is_kanji_char(c):
    return '\u4e00' <= c <= '\u9fff' or c in '々〇〆'

def clean_kanji(text):
    for c in text:
        if is_kanji_char(c):
            return c
    return None

def is_katakana(text):
    return bool(re.match(r'^[ァ-ヶー]+$', text))

def is_hiragana(text):
    return bool(re.match(r'^[ぁ-ん]+$', text))

def is_footer(txt):
    if not txt:
        return True
    if re.search(r'20\d{2}/|indd|本表NN', txt):
        return True
    if re.match(r'^[0-9:\s]+$', txt):
        return True
    return False

def extract(pdf_path):
    entries = []
    current = None
    seen = set()

    with pdfplumber.open(pdf_path) as pdf:
        # Main table: pages 11–161 (1-indexed)
        for page_num in range(10, min(162, len(pdf.pages))):
            page = pdf.pages[page_num]
            words = page.extract_words(x_tolerance=2, y_tolerance=2)
            if not words:
                continue

            lines = defaultdict(list)
            for w in words:
                lines[round(w['top'])].append(w)

            for top in sorted(lines.keys()):
                line_words = sorted(lines[top], key=lambda w: w['x0'])
                if not line_words:
                    continue

                leftmost = line_words[0]
                if 90 < leftmost['x0'] < 150 and leftmost['text'] and is_kanji_char(leftmost['text'][0]):
                    kanji = clean_kanji(leftmost['text'])
                    if not kanji or kanji in seen or len(leftmost['text']) > 5:
                        continue
                    if current:
                        entries.append(current)
                    current = {
                        'kanji': kanji,
                        'onyomi': [],
                        'kunyomi': [],
                        'examples': []
                    }
                    seen.add(kanji)
                    # Process this line
                    for w in line_words:
                        if 160 < w['x0'] < 230:
                            txt = w['text'].strip('，。・')
                            if is_katakana(txt) and 1 <= len(txt) <= 6 and txt not in current['onyomi']:
                                current['onyomi'].append(txt)
                            elif is_hiragana(txt) and 1 <= len(txt) <= 8 and txt not in current['kunyomi']:
                                current['kunyomi'].append(txt)
                        elif 240 <= w['x0'] < 450:
                            # Example column (including some notes that sit nearby)
                            txt = w['text'].strip()
                            if txt and not is_footer(txt):
                                current['examples'].append(txt)
                elif current is not None:
                    # Continuation line
                    for w in line_words:
                        if 160 < w['x0'] < 230:
                            txt = w['text'].strip('，。・')
                            if is_katakana(txt) and 1 <= len(txt) <= 6 and txt not in current['onyomi']:
                                current['onyomi'].append(txt)
                            elif is_hiragana(txt) and 1 <= len(txt) <= 8 and txt not in current['kunyomi']:
                                current['kunyomi'].append(txt)
                        elif 240 <= w['x0'] < 450:
                            txt = w['text'].strip()
                            if txt and not is_footer(txt) and not re.match(r'^[ァ-ン]{1,4}(?:－[ァ-ン]+)?$', txt):
                                current['examples'].append(txt)

    if current:
        entries.append(current)
    return [e for e in entries if e['kanji'] != '漢']

def main():
    pdf_path = sys.argv[1] if len(sys.argv) > 1 else '/tmp/joyokanji.pdf'
    entries = extract(pdf_path)
    print(f"Extracted {len(entries)} kanji")

    with open('/workspace/artifacts/jouyou_kanji.json', 'w', encoding='utf-8') as f:
        json.dump(entries, f, ensure_ascii=False, indent=2)

    with open('/workspace/artifacts/jouyou_kanji.csv', 'w', encoding='utf-8', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['kanji', 'onyomi', 'kunyomi', 'examples'])
        for e in entries:
            writer.writerow([
                e['kanji'],
                ';'.join(e['onyomi']),
                ';'.join(e['kunyomi']),
                ';'.join(e['examples'])
            ])

    print("Wrote jouyou_kanji.json and jouyou_kanji.csv")

if __name__ == '__main__':
    main()
