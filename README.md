# Zairyou

This repository contains all site material and tooling for the Zairyou kanji
study web app. The hosted app lives at https://zairyou.com. To learn more about
the app itself, see the app's
[About](https://zairyou.com/about.html) page. To learn about the implementation,
see the [Design](#design) section in this readme.

# Local Development

Install dependencies via `npm install`. Note that we install wanakana so that
tsc can find its types, but it is a dev dependency. In production, we vendor
wanakana.

At the root of the project, run the TypeScript compiler:

```
npx tsc --watch
```

Also, you will need to serve the site up locally. For example, from the root
of the project:

```
python3 -m http.server -d site --bind 0.0.0.0
```

Binding is not necessary but may be required if you want to allow other machines
on your local network to connect to your development machine.

# Local Usage

Just serve the site locally. See the note in _Local Development_ about binding.

```
python3 -m http.server -d site --bind 0.0.0.0
```

# Curriculum Generation

[./tools](./tools) contains a variety of scripts used to generate content for
the app. You will need to install what is listed in `tools/requirements.txt`
to use the tools.

## Kanji

You will need a local copy of
[kanjidic2](https://www.edrdg.org/wiki/KANJIDIC_Project.html),
[KanjiVG](https://github.com/KanjiVG/kanjivg/releases) (note that we use the
`-stripped` release), and
[kradfile-u](https://github.com/jmettraux/kensaku/tree/master/data).

To generate the curriculum from scratch:

1. generate the jouyou kanji and Kangxi radical JSON database

   ```
   python3 tools/generate_kanji_and_radical_databases.py \
     --output-to ./site/dbs \
     path/to/kanjidic2.xml \
     path/to/kanjisvg_svg_files \
     path/to/kradfile-u \
     tools/cache/extracted-mext-jouyou-data.json
   ```
1. generate the kanji curriculum

   ```
   python3 tools/generate_curriculum.py --output-to ./site/dbs
   ```

You can parse the MEXT
[jouyou kanji specification](https://www.bunka.go.jp/kokugo_nihongo/sisaku/joho/joho/kijun/naikaku/pdf/joyokanjihyo_20101130.pdf)
yourself using `tools/extract_mext_jouyou.py`. Note that the output is not
perfect and needs to be hand-curated. We have already performed the curation
and saved the curated output in `tools/cache/extracted-mext-jouyou-data.json`.

# Deployment

From the project root on the master branch, run

```
./tools/deploy.sh
```

This will delete and then recreate the `prod` branch, build the site, copy the
site contents to a `docs` directory, make a commit on `prod`, push `prod` to
remote, and then return to the `master` branch.

# Design

The app is entirely a client-side experience with the exception of fetching app
data from whichever server is providing the application. Fetched app data,
including all data for the curriculum, is cached locally so that consecutive use
of the tool can be done entirely offline. `site/serviceWorker.js` makes all of
this possible. Note that when not in prod, the service worker prefers fetching
material from the network. This way your development changes are reflected
immediately, less any caching issues in your browser.

With the exception of the service worker and one-off inline scripts, all code
is TypeScript in `site/src`. The TypeScript configuration dumps transpiled
JavaScript into `site/scripts/`. We do vendor some source in
`site/scripts/vendor` for the sake of being able to cache the entire app locally.

Study `site/index.html` and `site/src/index.ts` as an entrypoint to the code,
to see how we load and then transact with static data. We use IndexedDB for all
local app data and state management with little exception. The few exceptions
are settings that we don't couple with exportable user state information:
light/dark theme selection and whether or not the user has dismissed the
getting-started message presented to users with no kanji review state.

We communicate with the user largely by `site/src/statusBar.ts`. We do print
some things to console, but in general, we want to surface errors, even ones
meant for developers, to users so that we can get reports of issues. Otherwise
we run the risk of printing to a console most users never check or can't even
open, for example if they're on a mobile device.

# Contributing

If you issue a patch, we ask that your changes be as surgical as possible and
that you provide clear explanations of your motivations and the problem or gap
you'd like to address. Please understand that we may modify your patch to align
the implementation with the conventions used in the project. We may also reject
your patch if it's not in the spirit of the use cases the app
is targeting, if it's a lot of churn for little benefit (unless it solves a
truly critical problem), or if it's a matter of contributor taste (ex: everyone
else does `foo`, so this project should do `foo` too).

If you'd like to contribute but are unsure about the fit of your idea in this
project, feel free to open an issue for discussion first.

Merge requests do not need to contain compiled JavaScript, but we ask that you
run the TypeScript compiler on your changes to check for errors. If you
introduce new files, make sure to add them to `PRECACHE_ASSETS` in
`site/serviceWorker.js`.

We have a minimal-dependency philosophy, aiming for just HTML, CSS, and
TypeScript, although we do vendor a few critical libraries we don't want to
reimplement. We don't aspire to use frameworks or bundlers.

Regarding the meanings of kanji, at this time, all meanings are taken as-is from
kanjidic2. There are certainly refinements we can make, either by simplifying
existing meanings or by adding missing but otherwise common meanings. We're
happy to do this, but please note that we won't spend excessive time
debating changes to meanings if we can't easily determine the change aligns with
common understanding of the kanji.

This project is built from scratch using entirely free resources. As such, we
will reject any change that attempts to introduce data we do not have a license
to use, such as intellectual property from commercial products.

By submitting a contribution, you agree that your contribution will be licensed
under the project's MIT License.

# License

All application data is provided under the MIT License ([LICENSE](./LICENSE)).
The only exception is if data Zairyou used from another source (see
[Credits](https://zairyou.com/about.html#credits)) uses a license which is not
the MIT License. In that case, that particular data is provided under its
corresponding license.
