/* cio PWA Service Worker v5.7 (Statik Tailwind + Ayrı Bundle + Cache-First Font/İkon + Çevrimdışı Korumalı) */
const APP_CACHE = 'cio-app-v5.7';
const CDN_CACHE = 'cio-cdn-v5.7';
const PRECACHE_URLS = [
  './',
  './index.html',
  './tailwind.min.css?v=5.7',
  './styles.css?v=5.7',
  './app.js?v=5.7',
  './manifest.json',
  './favicon.ico',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png'
];
const CDN_PRECACHE_URLS = [
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap'
];
const CDN_HOSTS = new Set([
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net'
]);

function cleanResponse(res) {
  if (!res || !res.redirected) return Promise.resolve(res);
  return res.arrayBuffer().then((buf) => {
    const headers = new Headers(res.headers);
    return new Response(buf, { status: res.status, statusText: res.statusText, headers });
  });
}

function precacheOne(cache, url) {
  return fetch(url, { cache: 'reload', credentials: 'same-origin', redirect: 'follow' })
    .then((res) => (res && res.ok) ? cleanResponse(res).then((clean) => {
      const cleanKey = new URL(url, self.location.href);
      const baseKey = cleanKey.origin + cleanKey.pathname;
      return Promise.all([
        cache.put(url, clean.clone()),
        baseKey !== cleanKey.href ? cache.put(baseKey, clean.clone()) : Promise.resolve()
      ]);
    }) : null)
    .catch(() => null);
}

function precacheCdnOne(cache, url) {
  return fetch(url, { mode: 'cors', credentials: 'omit', redirect: 'follow' })
    .then((res) => (res && (res.ok || res.type === 'opaque')) ? cache.put(url, res.clone()) : null)
    .catch(() => null);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(APP_CACHE).then((cache) => Promise.allSettled(PRECACHE_URLS.map((u) => precacheOne(cache, u)))),
      caches.open(CDN_CACHE).then((cache) => Promise.allSettled(CDN_PRECACHE_URLS.map((u) => precacheCdnOne(cache, u))))
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== APP_CACHE && k !== CDN_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isLiveApiRequest(url) {
  if (url.hostname.endsWith('supabase.co')) return true;
  if (url.hostname === 'open.er-api.com') return true;
  if (url.hostname === 'api.aladhan.com') return true;
  return false;
}

function notifyClientsUpdated() {
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    clients.forEach((c) => { try { c.postMessage({ type: 'APP_UPDATED' }); } catch (e) {} });
  }).catch(() => {});
}

function getCachedShell() {
  return caches.open(APP_CACHE)
    .then((cache) => cache.match('./index.html').then((m) => m || cache.match('./')))
    .then((m) => (m ? cleanResponse(m) : m));
}

function revalidateAppShell(reqUrl, hadCached, cachedEtag, cachedLen) {
  const opts = { cache: 'no-cache', credentials: 'same-origin', redirect: 'follow' };
  return fetch(reqUrl, opts)
    .then((res) => (res && res.ok) ? res : fetch('./index.html', opts))
    .then((res) => {
      if (!res || !res.ok) return null;
      return cleanResponse(res).then((clean) => {
        const newEtag = clean.headers.get('etag') || clean.headers.get('last-modified') || '';
        const newLen = clean.headers.get('content-length') || '';
        const c1 = clean.clone();
        const c2 = clean.clone();
        return caches.open(APP_CACHE).then((cache) =>
          Promise.all([cache.put('./index.html', c1), cache.put('./', c2)])
            .then(() => {
              if (hadCached && ((newEtag && cachedEtag && newEtag !== cachedEtag) || (newLen && cachedLen && newLen !== cachedLen))) {
                notifyClientsUpdated();
              }
              return clean;
            })
        );
      });
    })
    .catch(() => null);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (isLiveApiRequest(url)) return;

  // 1) HTML / Sayfa açılışı: Anında Önbellek (Stale-While-Revalidate)
  if (
    req.mode === 'navigate' ||
    (url.origin === self.location.origin && (url.pathname.endsWith('/') || /\.html?$/i.test(url.pathname)))
  ) {
    event.respondWith(
      getCachedShell().then((cached) => {
        const cachedEtag = cached ? (cached.headers.get('etag') || cached.headers.get('last-modified') || '') : '';
        const cachedLen = cached ? (cached.headers.get('content-length') || '') : '';
        const netPromise = revalidateAppShell(req.url, !!cached, cachedEtag, cachedLen);
        if (cached) {
          event.waitUntil(netPromise);
          return cached;
        }
        return netPromise.then((res) => res || new Response('Çevrimdışı — Lütfen internet bağlantınızı kontrol edin.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        }));
      })
    );
    return;
  }

  // 2) CDN (FontAwesome, Google Fonts, Chart.js, Supabase): Cache-First (uçak modunda ve yavaş ağda anında 0ms)
  if (CDN_HOSTS.has(url.hostname)) {
    event.respondWith(
      caches.open(CDN_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
            return res;
          }).catch(() => cached);
        })
      )
    );
    return;
  }

  // 3) Aynı kaynak statik dosyalar (CSS, JS, i18n JSON, ikonlar, manifest): Cache-First + sessiz arka plan güncelleme
  if (url.origin === self.location.origin) {
    const cleanKey = url.origin + url.pathname;
    event.respondWith(
      caches.open(APP_CACHE).then((cache) =>
        cache.match(req).then((m) => m || cache.match(cleanKey, { ignoreSearch: true })).then((cached) => {
          const networkPromise = fetch(req).then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone()).catch(() => {});
              cache.put(cleanKey, res.clone()).catch(() => {});
            }
            return res;
          }).catch(() => cached);
          if (cached) {
            event.waitUntil(networkPromise);
            return cached;
          }
          return networkPromise;
        })
      )
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : 'Ortak Alanda yeni bir hareket var.' };
  }
  const title = data.title || 'cio • Ortak Alan';
  const body = data.body || 'Yeni bir ortak alan hareketi var.';
  const tab = data.tab || 'shared';
  const subview = data.subview || 'activity';
  const url = data.url || (subview === 'activity' ? './#shared:activity' : './#shared');
  const opts = {
    body,
    icon: './icon-192.png?v=3.6',
    badge: './icon-192.png?v=3.6',
    tag: data.tag || ('cio-push-' + Date.now()),
    renotify: true,
    vibrate: [120, 60, 120],
    data: { url, tab, subview }
  };
  event.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = (event.notification && event.notification.data) || {};
  const targetTab = notifData.tab || 'shared';
  const targetSubview = notifData.subview || 'activity';
  const targetUrl = notifData.url || (targetSubview === 'activity' ? './#shared:activity' : './#shared');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if ('focus' in client) {
          try { client.postMessage({ type: 'OPEN_TAB', tab: targetTab, subview: targetSubview }); } catch (e) {}
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
