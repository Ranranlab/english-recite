/* ============================================================
   AI 前端：设置、调用 /api/ai、讲解缓存
   访问码只存本机 localStorage，密钥在 Cloudflare 后端
   ============================================================ */
(function () {
  'use strict';

  var SKEY = 'bcz_ai_v1';
  var CKEY = 'bcz_ai_explain_v1';
  var DEFAULT_MODEL = 'deepseek-ai/DeepSeek-V4-Flash';
  var CACHE_MAX = 200;

  function pickProvider(provider) {
    return provider === 'openai' ? 'openai' : 'siliconflow';
  }

  function settings() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(SKEY) || '{}') || {}; } catch (e) {}
    var ttsProvider = pickProvider(o.ttsProvider);
    // 旧版只有 voice 字段（硅基流动音色），迁移到 voiceSf
    var voiceSf = (typeof o.voiceSf === 'string' && o.voiceSf) ? o.voiceSf
      : ((typeof o.voice === 'string' && o.voice) ? o.voice : 'claire');
    var voiceOa = (typeof o.voiceOa === 'string' && o.voiceOa) ? o.voiceOa : 'nova';
    return {
      model: typeof o.model === 'string' && o.model ? o.model : DEFAULT_MODEL,
      code: typeof o.code === 'string' ? o.code : '',
      ttsProvider: ttsProvider,
      voiceSf: voiceSf,
      voiceOa: voiceOa,
      voice: ttsProvider === 'openai' ? voiceOa : voiceSf,
      ttsOn: o.ttsOn !== false,
      ttsSpeed: (typeof o.ttsSpeed === 'number' && isFinite(o.ttsSpeed))
        ? Math.min(1.3, Math.max(0.7, o.ttsSpeed)) : 0.92
    };
  }

  function saveSettings(partial) {
    var next = settings();
    if (partial && typeof partial.model === 'string') next.model = partial.model;
    if (partial && typeof partial.code === 'string') next.code = partial.code.trim();
    if (partial && typeof partial.ttsProvider === 'string') {
      next.ttsProvider = pickProvider(partial.ttsProvider);
    }
    if (partial && typeof partial.voiceSf === 'string' && partial.voiceSf) next.voiceSf = partial.voiceSf;
    if (partial && typeof partial.voiceOa === 'string' && partial.voiceOa) next.voiceOa = partial.voiceOa;
    if (partial && typeof partial.voice === 'string' && partial.voice) {
      // voice 视为当前 provider 的音色（兼容旧调用）
      if (next.ttsProvider === 'openai') next.voiceOa = partial.voice;
      else next.voiceSf = partial.voice;
    }
    if (partial && typeof partial.ttsOn === 'boolean') next.ttsOn = partial.ttsOn;
    if (partial && typeof partial.ttsSpeed === 'number' && isFinite(partial.ttsSpeed)) {
      next.ttsSpeed = Math.min(1.3, Math.max(0.7, partial.ttsSpeed));
    }
    next.voice = next.ttsProvider === 'openai' ? next.voiceOa : next.voiceSf;
    try { localStorage.setItem(SKEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }

  function call(task, payload) {
    var s = settings();
    if (!s.code) {
      return Promise.reject(new Error('先去「我的」里填 AI 访问码'));
    }
    var body = { task: task, model: s.model };
    Object.keys(payload || {}).forEach(function (k) { body[k] = payload[k]; });
    return fetch('/api/ai', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-access-code': s.code
      },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) {
          throw new Error((data && data.error) || ('AI 请求失败（' + res.status + '）'));
        }
        return data;
      });
    }, function () {
      throw new Error('网络不通，AI 请求没发出去');
    });
  }

  /* ---------- 讲解缓存 ---------- */
  function loadCache() {
    try {
      var o = JSON.parse(localStorage.getItem(CKEY) || '{}');
      return o && typeof o === 'object' ? o : {};
    } catch (e) { return {}; }
  }

  function cached(sentence) {
    var hit = loadCache()[sentence];
    return hit && hit.translation ? hit : null;
  }

  function explain(sentence, context) {
    var hit = cached(sentence);
    if (hit) return Promise.resolve(hit);
    return call('explain', { sentence: sentence, context: context || '' })
      .then(function (data) {
        var cache = loadCache();
        cache[sentence] = data;
        var keys = Object.keys(cache);
        while (keys.length > CACHE_MAX) {
          delete cache[keys.shift()];
        }
        try { localStorage.setItem(CKEY, JSON.stringify(cache)); } catch (e) {}
        return data;
      });
  }

  /* ---------- AI 语音（硅基流动 CosyVoice2 / OpenAI） ---------- */
  var ttsCache = {};   // key: provider|voice|speed|text -> blob URL，本次打开期间有效
  var ttsInflight = {}; // key -> Promise，预合成与点击同句时共享一个请求
  var userInFlight = 0; // 用户主动点击的请求数，预合成要让路

  /* IndexedDB 持久缓存：音频 Blob 存本机，关掉重开也不用重新合成 */
  var IDB_MAX = 300;
  var idbPromise = null;
  function idb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(function (resolve) {
      if (!window.indexedDB) { resolve(null); return; }
      var req;
      try { req = indexedDB.open('bcz-tts', 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = function () {
        var store = req.result.createObjectStore('audio', { keyPath: 'key' });
        store.createIndex('at', 'at');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
      req.onblocked = function () { resolve(null); };
    });
    return idbPromise;
  }
  function idbGet(key) {
    var timeout = new Promise(function (resolve) { setTimeout(function(){ resolve(null); }, 800); });
    return Promise.race([timeout, idb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          var req = db.transaction('audio').objectStore('audio').get(key);
          req.onsuccess = function () { resolve(req.result && req.result.blob ? req.result.blob : null); };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    })]);
  }
  function idbPut(key, blob) {
    return idb().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction('audio', 'readwrite');
        var store = tx.objectStore('audio');
        store.put({ key: key, blob: blob, at: Date.now() });
        var countReq = store.count();
        countReq.onsuccess = function () {
          var excess = countReq.result - IDB_MAX;
          if (excess <= 0) return;
          var cursorReq = store.index('at').openCursor();
          cursorReq.onsuccess = function () {
            var cursor = cursorReq.result;
            if (cursor && excess > 0) { cursor.delete(); excess--; cursor.continue(); }
          };
        };
      } catch (e) {}
    });
  }

  function fetchTts(key, text, provider, voice, sp, code) {
    var ctl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 70000) : null;
    return fetch('/api/tts', {
      signal: ctl ? ctl.signal : undefined,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-access-code': code
      },
      body: JSON.stringify({ text: String(text).slice(0, 600), provider: provider, voice: voice, speed: sp })
    }).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return null; }).then(function (data) {
          throw new Error((data && data.error) || ('语音请求失败（' + res.status + '）'));
        });
      }
      return res.blob();
    }, function () {
      throw new Error('语音请求超时或网络不通');
    }).then(function (blob) {
      if (timer) clearTimeout(timer);
      if (!blob || blob.size < 200) throw new Error('语音服务返回了空音频');
      idbPut(key, blob);
      var url = URL.createObjectURL(blob);
      ttsCache[key] = url;
      return url;
    }, function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  /* 取音频：内存 -> IndexedDB -> 网络。同 key 并发只发一个请求。 */
  function getTts(text, speed, opts) {
    var s = settings();
    var code = (opts && opts.code) || s.code;
    if (!code) return Promise.reject(new Error('先去「我的」里填 AI 访问码'));
    var provider = pickProvider((opts && opts.provider) || s.ttsProvider);
    var voice = (opts && opts.voice) ||
      (provider === 'openai' ? s.voiceOa : s.voiceSf);
    var sp = typeof speed === 'number' && isFinite(speed) ? speed : 1;
    var key = provider + '|' + voice + '|' + sp + '|' + text;
    if (ttsCache[key]) return Promise.resolve(ttsCache[key]);
    if (ttsInflight[key]) return ttsInflight[key];
    var promise = idbGet(key).then(function (blob) {
      if (blob && blob.size >= 200) {
        var url = URL.createObjectURL(blob);
        ttsCache[key] = url;
        return url;
      }
      return fetchTts(key, text, provider, voice, sp, code);
    });
    ttsInflight[key] = promise;
    var clear = function () { if (ttsInflight[key] === promise) delete ttsInflight[key]; };
    promise.then(clear, clear);
    return promise;
  }

  function tts(text, speed, opts) {
    prefetchQueue = [];   // 用户点击优先，停掉本轮预合成
    userInFlight++;
    var done = function () { userInFlight--; };
    var promise = getTts(text, speed, opts);
    promise.then(done, done);
    return promise;
  }

  /* 预合成：串行、间隔 300ms、失败立即停本轮（防 429），用户点击优先 */
  var prefetchQueue = [];
  var prefetchRunning = false;
  function prefetch(texts, speed) {
    return;   // 硅基流动 L0 语音 RPM 太低，预合成会吃光额度，已停用
    var s = settings();
    if (!s.code || !s.ttsOn || !texts || !texts.length) return;
    prefetchQueue = texts.slice(0, 3).map(function (t) { return { text: t, speed: speed }; });
    if (!prefetchRunning) runPrefetch();
  }
  function runPrefetch() {
    prefetchRunning = true;
    var step = function () {
      if (!prefetchQueue.length) { prefetchRunning = false; return; }
      var s = settings();
      if (!s.code || !s.ttsOn) { prefetchQueue = []; prefetchRunning = false; return; }
      if (userInFlight > 0) { setTimeout(step, 250); return; }
      var item = prefetchQueue.shift();
      getTts(item.text, item.speed).then(function () {
        setTimeout(step, 900);
      }, function () {
        prefetchQueue = [];
        prefetchRunning = false;
      });
    };
    step();
  }

  window.AI = {
    settings: settings,
    saveSettings: saveSettings,
    call: call,
    cached: cached,
    explain: explain,
    vocab: function (title, text) { return call('vocab', { title: title, text: text }); },
    ask: function (selection, sentence, title) {
      return call('ask', { selection: selection, sentence: sentence, title: title || '' });
    },
    clean: function (paras) { return call('clean', { paras: paras }); },
    tts: tts,
    prefetch: prefetch
  };
})();
