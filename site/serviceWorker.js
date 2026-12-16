/*
 * Service Worker for Zairyou.
 *
 * Provides atomic versioned caching (preventing mixed old/new HTML and script
 * versions after a deploy) and full offline browsing once visited.
 *
 * On the `master` branch (local development), `CACHE_VERSION` stays `"dev"`
 * and requests use a network-first strategy so local edits appear immediately
 * on refresh while still falling back to cache offline. During production
 * deployment, `tools/deploy.sh` stamps `CACHE_VERSION` with the git commit SHA
 * so production serves precached assets cache-first from an atomic,
 * version-isolated cache.
 */

const CACHE_PREFIX = "zairyou-";
const CACHE_VERSION = "dev";
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./about.html",
  "./handwriting_test.html",
  "./learn.html",
  "./materials.html",
  "./material_detail.html",
  "./results.html",
  "./review.html",
  "./settings.html",
  "./special.html",
  "./stroke_review.html",
  "./css/pico.slate.min.css",
  "./css/zairyou.css",
  "./scripts/appUpdate.js",
  "./scripts/batchBuilder.js",
  "./scripts/chamferRecognizer.js",
  "./scripts/constants.js",
  "./scripts/database.js",
  "./scripts/handwritingTest.js",
  "./scripts/index.js",
  "./scripts/itemHtml.js",
  "./scripts/learn.js",
  "./scripts/levenshtein.js",
  "./scripts/loader.js",
  "./scripts/materialDetail.js",
  "./scripts/materials.js",
  "./scripts/onboarding.js",
  "./scripts/results.js",
  "./scripts/review.js",
  "./scripts/settings.js",
  "./scripts/special.js",
  "./scripts/statusBar.js",
  "./scripts/strokeReview.js",
  "./scripts/theme.js",
  "./scripts/types.js",
  "./scripts/vendor/temporal-polyfill.min.js",
  "./scripts/vendor/wanakana.esm.js",
  "./dbs/curriculum.json",
  "./dbs/jouyou_kanji.json",
  "./dbs/jouyou_kanji_svgs.json",
  "./dbs/kangxi_radicals.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Use `cache: "reload"` so each precached file is fetched fresh from the
    // server rather than copied from a potentially stale HTTP browser cache.
    const requests = PRECACHE_ASSETS.map(
      (asset) => new Request(asset, { cache: "reload" })
    );
    await cache.addAll(requests);
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(
      cacheNames
        .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
        .map((name) => caches.delete(name))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  // Match HTML navigations ignoring query strings so URLs like
  // `review.html?mode=learn&...` and `material_detail.html?type=kanji&...`
  // resolve cleanly from the precache when offline.
  const matchOptions = request.mode === "navigate" ? { ignoreSearch: true } : undefined;

  if (CACHE_VERSION === "dev") {
    event.respondWith(networkFirst(request, matchOptions));
  } else {
    event.respondWith(cacheFirst(request, matchOptions));
  }
});

/**
 * Serves from the active versioned cache first, falling back to the network if
 * the asset is not precached.
 *
 * @param {Request} request - The incoming fetch request.
 * @param {CacheQueryOptions} [matchOptions] - Optional cache match options.
 * @return {Promise<Response>} The cached or fetched response.
 */
async function cacheFirst(request, matchOptions) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, matchOptions);
  if (cached) {
    return cached;
  }
  return fetch(request);
}

/**
 * Fetches from the network first (updating the dev cache on success), falling
 * back to the cache when offline.
 *
 * @param {Request} request - The incoming fetch request.
 * @param {CacheQueryOptions} [matchOptions] - Optional cache match options.
 * @return {Promise<Response>} The fetched or cached response.
 */
async function networkFirst(request, matchOptions) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request, matchOptions);
    if (cached) {
      return cached;
    }
    throw new Error(`Offline and no cached response for ${request.url}`);
  }
}
