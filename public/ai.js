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

  function settings() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(SKEY) || '{}') || {}; } catch (e) {}
    return {
      model: typeof o.model === 'string' && o.model ? o.model : DEFAULT_MODEL,
      code: typeof o.code === 'string' ? o.code : '',
      voice: typeof o.voice === 'string' && o.voice ? o.voice : 'claire',
      ttsOn: o.ttsOn !== false
    };
  }

  function saveSettings(partial) {
    var next = settings();
    if (partial && typeof partial.model === 'string') next.model = partial.model;
    if (partial && typeof partial.code === 'string') next.code = partial.code.trim();
    if (partial && typeof partial.voice === 'string') next.voice = partial.voice;
    if (partial && typeof partial.ttsOn === 'boolean') next.ttsOn = partial.ttsOn;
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

  /* ---------- AI 语音（CosyVoice2） ---------- */
  var ttsCache = {};   // key: voice|speed|text -> blob URL，本次打开期间有效

  function tts(text, speed) {
    var s = settings();
    if (!s.code) {
      return Promise.reject(new Error('先去「我的」里填 AI 访问码'));
    }
    var sp = typeof speed === 'number' && isFinite(speed) ? speed : 1;
    var key = s.voice + '|' + sp + '|' + text;
    if (ttsCache[key]) return Promise.resolve(ttsCache[key]);
    var ctl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctl ? setTimeout(function(){ ctl.abort(); }, 25000) : null;
    return fetch('/api/tts', {
      signal: ctl ? ctl.signal : undefined,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-access-code': s.code
      },
      body: JSON.stringify({ text: String(text).slice(0, 600), voice: s.voice, speed: sp })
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
      var url = URL.createObjectURL(blob);
      ttsCache[key] = url;
      return url;
    });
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
    tts: tts
  };
})();
