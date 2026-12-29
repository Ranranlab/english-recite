/* ============================================================
   云端同步（Cloudflare KV）：仅站长模式 + 访问码启用。
   整包同步四件套：词条进度 / 文章 / 划词笔记 / 自定义词条。
   AI 设置（含访问码与 BYOK key）和讲解缓存不同步。
   冲突策略：last-write-wins（按 updatedAt）。本地有未推送变更
   且云端更新时以云端为准——单用户多设备场景可接受。
   ============================================================ */
(function () {
  'use strict';

  var KEYS = {
    progress: 'bcz_progress_v1',
    articles: 'bcz_articles_v1',
    notes: 'bcz_notes_v1',
    custom: 'bcz_custom_items_v1'
  };
  var SYNC_AT_KEY = 'bcz_sync_at';
  var CHECK_MS = 20000;

  var lastHash = null;      // 上次已同步（或已确认与云端一致）的数据哈希
  var pushing = false;
  var started = false;

  function settings() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem('bcz_ai_v1') || '{}') || {}; } catch (e) {}
    return {
      mode: o.mode === 'byok' ? 'byok' : 'owner',
      code: typeof o.code === 'string' ? o.code.trim() : ''
    };
  }
  function enabled() {
    var s = settings();
    return s.mode === 'owner' && !!s.code;
  }

  function readKey(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }
  function collect() {
    return {
      progress: readKey(KEYS.progress, null),
      articles: readKey(KEYS.articles, { arts: [] }),
      notes: readKey(KEYS.notes, []),
      custom: readKey(KEYS.custom, [])
    };
  }
  function hashData(data) {
    var s = JSON.stringify(data);
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return s.length + ':' + h;
  }
  function syncAt() {
    try { return localStorage.getItem(SYNC_AT_KEY) || ''; } catch (e) { return ''; }
  }
  function setSyncAt(iso) {
    try { localStorage.setItem(SYNC_AT_KEY, iso); } catch (e) {}
  }

  function setStatus(text) {
    var el = document.getElementById('syncStatus');
    if (el) el.textContent = text;
  }
  function statusSynced(iso) {
    var d = new Date(iso);
    var hh = ('0' + d.getHours()).slice(-2);
    var mm = ('0' + d.getMinutes()).slice(-2);
    setStatus('云端同步：已同步 ' + hh + ':' + mm);
  }

  function api(path, body, keepalive) {
    return fetch(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-access-code': settings().code
      },
      body: JSON.stringify(body || {}),
      keepalive: !!keepalive
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
        return j;
      });
    });
  }

  /* 云端数据覆盖本地四件套；类型不对的件跳过（保留本地）。
     覆盖后 reload，各模块加载时走自己的 sanitize 清洗。 */
  function applyCloud(data, updatedAt) {
    if (!data || typeof data !== 'object') return false;
    var wrote = false;
    function put(key, val, ok) {
      if (!ok) return;
      try { localStorage.setItem(key, JSON.stringify(val)); wrote = true; } catch (e) {}
    }
    put(KEYS.progress, data.progress,
        !!data.progress && typeof data.progress === 'object' && !!data.progress.items);
    put(KEYS.articles, data.articles,
        !!data.articles && typeof data.articles === 'object' && Array.isArray(data.articles.arts));
    put(KEYS.notes, data.notes, Array.isArray(data.notes));
    put(KEYS.custom, data.custom, Array.isArray(data.custom));
    if (!wrote) return false;
    setSyncAt(updatedAt);   // 先记时间戳再 reload，防循环覆盖
    lastHash = hashData(collect());
    return true;
  }

  function reloadOnce(updatedAt) {
    try {
      if (sessionStorage.getItem('bcz_sync_reloaded') === updatedAt) return;
      sessionStorage.setItem('bcz_sync_reloaded', updatedAt);
    } catch (e) {}
    location.reload();
  }

  function push(keepalive) {
    if (!enabled() || pushing) return Promise.resolve(false);
    var data = collect();
    var hash = hashData(data);
    if (hash === lastHash && !keepalive) return Promise.resolve(false);
    var updatedAt = new Date().toISOString();
    pushing = true;
    setStatus('云端同步：同步中…');
    return api('/api/sync/push', { v: 1, updatedAt: updatedAt, data: data }, keepalive)
      .then(function () {
        lastHash = hash;
        setSyncAt(updatedAt);
        statusSynced(updatedAt);
        return true;
      })
      .catch(function () {
        setStatus('云端同步：同步失败，稍后自动重试');
        return false;
      })
      .then(function (r) { pushing = false; return r; });
  }

  /* 拉云端：云端更新→覆盖本地并 reload；云端空→推本地；
     云端不新于本地→本地与云端不一致就推本地。 */
  function pullAndReconcile() {
    if (!enabled()) { setStatus('云端同步：未启用（站长模式 + 访问码）'); return Promise.resolve(false); }
    return api('/api/sync/pull', {})
      .then(function (j) {
        if (j.empty || !j.data) {
          lastHash = null;
          return push(false);
        }
        var cloudAt = j.updatedAt || '';
        if (cloudAt > syncAt()) {
          if (applyCloud(j.data, cloudAt)) {
            statusSynced(cloudAt);
            reloadOnce(cloudAt);
            return true;
          }
        }
        var localHash = hashData(collect());
        if (localHash === hashData(j.data)) {
          lastHash = localHash;
          if (cloudAt) setSyncAt(cloudAt);
          statusSynced(cloudAt || new Date().toISOString());
          return false;
        }
        lastHash = null;
        return push(false);
      })
      .catch(function () {
        setStatus('云端同步：同步失败，稍后自动重试');
        return false;
      });
  }

  function checkDirty() {
    if (!enabled() || pushing) return;
    if (hashData(collect()) !== lastHash) push(false);
  }

  function init() {
    if (started) return;
    started = true;
    var btn = document.getElementById('syncNow');
    if (btn) btn.addEventListener('click', function () { pullAndReconcile(); });
    if (!enabled()) {
      setStatus('云端同步：未启用（站长模式 + 访问码）');
      return;
    }
    lastHash = hashData(collect());
    pullAndReconcile();
    setInterval(checkDirty, CHECK_MS);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' &&
          hashData(collect()) !== lastHash) {
        push(true);   // keepalive，页面关掉也能发完
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.SYNC = {
    enabled: enabled,
    collect: collect,
    hashData: hashData,
    applyCloud: applyCloud,
    push: push,
    pullAndReconcile: pullAndReconcile,
    checkDirty: checkDirty,
    _setLastHash: function (h) { lastHash = h; },
    _lastHash: function () { return lastHash; }
  };
})();
