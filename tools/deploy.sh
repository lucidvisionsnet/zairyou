set -euo pipefail

if [ ! -d "site" ]; then
  echo "site dir not found. Are you running from the project root?"
  exit 1
fi

if [ "$(git branch --show-current 2>/dev/null)" != "master" ]; then
  echo "Not on master. You can only deploy to prod from the master branch."
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "Working tree is not clean. Commit or stash changes before deploying."
  exit 1
fi

git branch -D prod || true
git checkout -b prod
npx tsc --sourceMap || exit 1
rm -r docs || true
cp -r site docs
rm -r docs/src
deploy_version="$(git rev-parse --short HEAD)"
sed -i "s/const CACHE_VERSION = \"dev\";/const CACHE_VERSION = \"${deploy_version}\";/" docs/serviceWorker.js
grep -q "const CACHE_VERSION = \"${deploy_version}\";" docs/serviceWorker.js || exit 1
static_data_version="$(sha256sum docs/dbs/*.json | sha256sum | cut -c1-12)"
sed -i "s/const STATIC_DATA_VERSION = \"dev\";/const STATIC_DATA_VERSION = \"${static_data_version}\";/" docs/scripts/loader.js
grep -q "const STATIC_DATA_VERSION = \"${static_data_version}\";" docs/scripts/loader.js || exit 1
sed -i "s|<code id=\"app-version\">dev</code>|<code id=\"app-version\">${deploy_version}</code>|" docs/about.html
grep -q "<code id=\"app-version\">${deploy_version}</code>" docs/about.html || exit 1
git add docs
# Our .gitignore ignores map files. Add them explicitly here.
git add -f docs/scripts/*.js.map
git commit -m "Deploy ${deploy_version} via tools/deploy.sh"
git push -f --set-upstream origin prod
git checkout master
