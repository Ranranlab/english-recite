/* 30 天英语背诵 - 离线缓存 */
var CACHE = 'bcz-v86';
var ASSETS = [
  './rain.css?v=85',
  './art/rain/hero-mask.svg', './art/rain/bg-paper.webp', './art/rain/hydrangea-tape.webp', './art/rain/seedling.webp',
  './art/rain/basket.webp', './art/rain/books.webp', './art/rain/daisy.webp', './art/rain/fern.webp',
  './art/rain/forgetmenot.webp', './art/rain/gardenjar.webp', './art/rain/hydrangea.webp', './art/rain/ivy.webp',
  './art/rain/lemon.webp', './art/rain/seedpacket.webp', './art/rain/succulent.webp', './art/rain/wateringcan.webp',
  './art/rain/letters.webp', './art/rain/vase.webp', './art/rain/teacup.webp', './art/rain/candle.webp',
  './art/rain/hero-01.webp', './art/rain/hero-02.webp', './art/rain/hero-03.webp',
  './art/rain/hero-04.webp', './art/rain/hero-05.webp',
  './today.css?v=85', './review.css?v=85', './fonts/recite-song.woff', './fonts/recall-song.woff',
  './art/peek.webp', './art/sun-watercolor.png', './art/moon-vine.webp',
  './', './index.html', './data.js', './ai.js?v=85', './notes.js?v=85', './app.js?v=85', './articles.js?v=85', './sync.js',
  './manifest.json?v=85', './apple-touch-icon.png', './icon-192.png?v=85', './icon-512.png?v=85',
  './vendor/pdf.min.js', './vendor/pdf.worker.min.js',
  './fonts/eb-garamond-latin-400-normal.woff2',
  './fonts/eb-garamond-latin-400-italic.woff2',
  './fonts/eb-garamond-latin-500-normal.woff2',
  './fonts/eb-garamond-latin-600-normal.woff2',
  './art/hero.jpg', './art/pot.jpg', './decor-art.js',
  './bunny-art-1.js', './bunny-art-2.js', './bunny-art-3.js',
  './bunny-art-4.js', './bunny-art-5.js',
  './moon-art-1.js', './moon-art-2.js', './moon-art-3.js',
  './moon-art-4.js', './moon-art-5.js', './moon-decor.js'
];

// 每个系列有一张共用牌背和四张牌面。
'ABCDEFGHI'.split('').forEach(function(series) {
  ['', '1', '2', '3', '4'].forEach(function(number) {
    ASSETS.push('./art/tarot/' + series + number + '.webp');
  });
});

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
