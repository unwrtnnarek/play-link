// Keeps the entry page on the phone, so that the widget and the QR code open
// the game on a bad connection or without one. A newer page always wins while
// the site answers. The encrypted season files are stored by unlock.js.
const SHELL = 'sveta-shell';
let silent = 0;
const home = new URL('./', self.registration.scope).href;
const list = new URL('manifest.bin', home).href;

// no-store: the browser's own cache would queue this request behind an older
// one that still hangs.
async function download(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error('Download failed: ' + response.status);
    const body = await response.arrayBuffer();
    return new Response(body, { headers: { 'Content-Type': response.headers.get('Content-Type') ?? '' } });
  } finally {
    clearTimeout(timer);
  }
}

// The page names its scripts with a version and its fonts. They are saved
// before the page itself: a stored page is always complete.
async function savePage(page) {
  const cache = await caches.open(SHELL);
  const html = await page.clone().text();
  const names = [...html.matchAll(/(?:src="|url\(")([\w.-]+\.(?:js|woff2)(?:\?[\w=.-]+)?)"/g)].map((match) => match[1]);
  const files = [...new Set(names)].map((name) => new URL(name, home).href);
  await Promise.all(files.map(async (file) => {
    if (!await cache.match(file)) await cache.put(file, await download(file));
  }));
  await cache.put(home, page);
  const current = new Set([home, list, ...files]);
  for (const request of await cache.keys()) if (!current.has(request.url)) await cache.delete(request);
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(download(home).then(savePage));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// The saved copy answers when the site is silent for a few seconds. It is
// marked, so that the page can look for a newer list later.
async function newest(event, url, save) {
  const match = await caches.match(url, { cacheName: SHELL });
  const saved = match && new Response(await match.arrayBuffer(),
    { headers: { 'Content-Type': match.headers.get('Content-Type') ?? '', 'X-Saved': '1' } });
  if (saved && !navigator.onLine) return saved;
  const live = download(url);
  if (save) event.waitUntil(live.then((response) => save(response.clone())).catch(() => {}));
  if (!saved) return live;
  let timer;
  const patience = Date.now() - silent < 30000 ? 1500 : 5000;
  const late = new Promise((resolve, reject) => { timer = setTimeout(reject, patience); });
  try {
    const response = await Promise.race([live, late]);
    silent = 0;
    return response;
  } catch {
    silent = Date.now();
    live.catch(() => {});
    return saved;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !url.href.startsWith(home)) return;
  const name = url.href.slice(home.length).split('#')[0];
  if (event.request.mode === 'navigate') {
    if (/^(index\.html)?(\?|$)/.test(name)) event.respondWith(newest(event, home, savePage));
  } else if (name === 'manifest.bin') {
    // unlock.js saves the list itself once every file in it is on the phone.
    event.respondWith(newest(event, list));
  } else if (/\.(js\?v=[\w-]+|woff2)$/.test(name)) {
    event.respondWith(caches.match(url.href, { cacheName: SHELL }).then((saved) => saved ?? fetch(event.request)));
  }
});
