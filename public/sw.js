/* Recite - 离线缓存。版本号只维护两处：这里的 CACHE 与 app.js 显示版；资源 URL 不带 ?v=，代码文件 network-first 保证新鲜。 */
var CACHE = 'bcz-v106';
var IMG_CACHE = 'bcz-img'; // 插画持久缓存：升级不清，用到时 SWR 写入
// 只预缓存代码、字体、pdf.js 与首屏必需图；插画（rain/tarot/bunny/moon/decor）用到时再缓存
var ASSETS = [
  './', './index.html', './data.js', './ai.js', './notes.js', './app.js', './articles.js', './sync.js',
  './today.css', './review.css', './rain.css', './manifest.json',
  './apple-touch-icon.png', './icon-192.png', './icon-512.png',
  './vendor/pdf.min.js', './vendor/pdf.worker.min.js',
  './fonts/eb-garamond-latin-400-normal.woff2',
  './fonts/eb-garamond-latin-400-italic.woff2',
  './fonts/eb-garamond-latin-500-normal.woff2',
  './fonts/eb-garamond-latin-600-normal.woff2',
  './fonts/recite-song.woff', './fonts/recall-song.woff',
  './art/hero.jpg'
];
var ART_RE = /(bunny-art-\d|moon-art-\d|moon-decor|decor-art)\.js$|\.(webp|png|jpg|jpeg|svg|gif)$/;

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll(ASSETS.map(function (path) {
        return new Request(path, {cache:'no-cache'});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('bcz-v') === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || req.url.indexOf('http') !== 0) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req, {cache:'no-cache'}).then(function (res) {
        if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { return c.put('./index.html', copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('./index.html').then(function (r) { return r || caches.match('./'); });
      })
    );
    return;
  }

  // 插画走持久缓存 SWR：用到时写入，升级版本不清除
  if (ART_RE.test(path)) {
    e.respondWith(
      caches.open(IMG_CACHE).then(function (cache) {
        return cache.match(req).then(function (hit) {
          var net = fetch(req).then(function (res) {
            if (res && res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
            return res;
          }).catch(function () { return hit; });
          return hit || net;
        });
      })
    );
    return;
  }

  // 代码文件走 network-first，避免新页面配旧 JS 或 CSS 的版本错位；离线时回落缓存
  var path = new URL(req.url).pathname;
  if (/\.(js|css|html|json)$/.test(path)) {
    e.respondWith(
      fetch(req, {cache:'no-cache'}).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return caches.match(req); })
    );
    return;
  }

  // 静态资源 stale-while-revalidate
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
