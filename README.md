# Zairyou

This repository contains all site material and tooling for the Zairyou kanji
study web app. The hosted app lives at https://zairyou.com. To learn more about
the app itself, see the app's
[About](https://zairyou.com/about.html) page. To learn about the implementation,
see the [Design](#design) section in this readme.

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

# License

All application data is provided under the MIT License ([LICENSE](./LICENSE)).
The only exception is if data Zairyou used from another source (see
[Credits](https://zairyou.com/about.html#credits)) uses a license which is not
the MIT License. In that case, that particular data is provided under its
corresponding license.
