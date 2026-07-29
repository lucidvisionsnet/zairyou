# zairyou

This repository contains all site material and tooling for the Zairyou kanji
study web app. To learn more about the technical details of the app, see
[./DESIGN.md](./DESIGN.md).

# Local Development

Install the TypeScript compiler and then run it as you please. For example, if
you installed it via npm and you want to run it in daemon mode, from the root
of the project:

```
npx tsc --watch
```

Also, you will need to serve the site up locally. For example, from the root
of the project:

```
python3 -m http.server -d site --bind 0.0.0.0
```

Binding is not necessary unless you want to allow other machines on your local
network to connect to your development machine.

# Local Usage

Just serve the site locally. Binding is not necessary unless you want to allow
other machines on your local network to connect to your development machine.

```
python3 -m http.server -d site --bind 0.0.0.0
```

# Curriculum Generation

[./tools](./tools) contains a variety of scripts used to generate content for
the app. You will also need a local copy of
[kanjidic2](https://www.edrdg.org/wiki/KANJIDIC_Project.html),
[KanjiVG](https://github.com/KanjiVG/kanjivg/releases) (note that we use the
`-stripped` release), and
[kradfile-u](https://github.com/jmettraux/kensaku/tree/master/data).

To generate the curriculum from scratch:

1. generate the jouyou kanji and kangxi radical JSON database

   ```
   python3 tools/generate_kanji_and_radical_databases.py \
     --output-to ./dbs \
     path/to/kanjidic2.xml \
     path/to/kanjisvg_svg_files \
     path/to/kradfile-u
   ```
1. generate the kanji curriculum

   ```
   python3 tools/generate_curriculum.py
   ```

# Deployment

From the project root on the master branch, run

```
./tools/deploy.sh
```

This will delete and then recreate the `prod` branch, build the site, copy the
site contents to a `docs` directory, make a commit on `prod`, push `prod` to
remote, and then return to the `master` branch.
