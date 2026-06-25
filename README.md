# zairyou

This repository contains all site material and tooling for the Zairyou kanji
study web app. To learn more about the technical details of the app, see
[./DESIGN.md](./DESIGN.md).

# Local Development / Usage

Run `python3 -m http.server` from the root of this repository to serve the site
up.

# Curriculum Generation

[./tools](./tools) contains a variety of scripts used to generate content for
the app. You will also need a local copy of
[kanjidic2](https://www.edrdg.org/wiki/KANJIDIC_Project.html) and
[KanjiVG](https://github.com/KanjiVG/kanjivg/releases). Note that we use the
`-stripped` KanjiVG release.

To generate the curriculum from scratch:

1. generate the jouyou kanji and kangxi radical JSON database

   ```
   python3 tools/generate_kanji_and_radical_databases.py \
     --output-to ./dbs \
     path/to/kanjidic2.xml \
     kanjisvg path/to/kanjisvg_svg_files/
   ```
1. generate the kanji curriculum

   ```
   python3 tools/generate_curriculum.py
   ```
