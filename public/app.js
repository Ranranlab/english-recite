/* 跟随系统 / 阳光书房 / 月光书房 / 雨后花园 */
var THEME_BG = { sunroom: '#FDF9F1', moonroom: '#24313A', raingarden: '#EEF3F0' };
var themePref = 'auto';
var themeEffective = 'sunroom';
var darkMq = null;
try { darkMq = window.matchMedia('(prefers-color-scheme: dark)'); } catch (e) {}
function resolveTheme(pref) {
  if (pref === 'auto') return (darkMq && darkMq.matches) ? 'moonroom' : 'sunroom';
  return THEME_BG[pref] ? pref : 'sunroom';
}
function applyTheme(pref, save) {
  if (pref === 'cream' || pref === 'mist' || pref === 'matcha') pref = 'sunroom';
  if (pref === 'night') pref = 'moonroom';
  if (pref !== 'auto' && !THEME_BG[pref]) pref = 'auto';
  themePref = pref;
  themeEffective = resolveTheme(pref);
  document.documentElement.setAttribute('data-theme', themeEffective);
  document.documentElement.setAttribute('data-theme-pref', pref);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_BG[themeEffective]);
  var btns = document.querySelectorAll('[data-theme-option]');
  for (var i = 0; i < btns.length; i++)
    btns[i].classList.toggle('on', btns[i].getAttribute('data-theme-option') === pref);
  if (save) { try { localStorage.setItem('bcz_theme', pref); } catch (e) {} }
  if (window.__onThemeChange) window.__onThemeChange(themeEffective);
  return themeEffective;
}
applyTheme((function () {
  try { return localStorage.getItem('bcz_theme') || 'auto'; } catch (e) { return 'auto'; }
})(), false);
if (darkMq) {
  var onSysChange = function () { if (themePref === 'auto') applyTheme('auto', false); };
  if (darkMq.addEventListener) darkMq.addEventListener('change', onSysChange);
  else if (darkMq.addListener) darkMq.addListener(onSysChange);
}

/* ============ 数据与状态 ============ */
var DATA = window.BCZ_DATA;
var GRAM = DATA.grammar;

/* ---------- AI 提取的自定义词条 ---------- */
var CUSTOM_KEY = 'bcz_custom_items_v1';
var VOCAB_TYPES = ['单词', '词组', '习语', '搭配'];
/* ---- 导入/存储数据清洗：备份文件可能被篡改，一律按不可信处理 ---- */
var ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
function validId(id){ return typeof id === 'string' && ID_RE.test(id); }
function limitStr(v, max){ return String(v == null ? '' : v).slice(0, max); }
function clampCount(v){
  var n = Math.floor(Number(v));
  if (!isFinite(n) || n < 0) return 0;
  return Math.min(n, 10000);
}
function validDateStr(v){
  if (typeof v !== 'string') return false;
  var m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  var y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  var dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
function sanitizeStrList(list, maxItems, maxLen){
  if (!Array.isArray(list)) return null;
  var out = list.slice(0, maxItems).map(function(x){ return limitStr(x, maxLen); })
    .filter(function(x){ return x.trim(); });
  return out.length ? out : null;
}
/* strictId: 导入备份时 id 不合规直接丢弃该条；AI 提取无 id 时允许后续生成 */
function sanitizeItem(it, sourceTitle, strictId){
  it = it || {};
  var term = limitStr(it.term, 200).trim();
  if (!term) return null;
  if (strictId && it.id != null && !validId(it.id)) return null;
  return {
    id: validId(it.id) ? it.id : null,
    term: term,
    type: VOCAB_TYPES.indexOf(it.type) >= 0 ? it.type : '单词',
    ipa: limitStr(it.ipa, 100).trim() || '—',
    cn: limitStr(it.cn, 1000),
    en: limitStr(it.en, 2000),
    ex: limitStr(it.ex, 2000),
    cloze: limitStr(it.cloze || it.ex, 2000),
    tc: limitStr(it.tc || sourceTitle || 'AI 提取', 200),
    tags: sanitizeStrList(it.tags, 20, 100) || ['AI 提取'],
    accept: sanitizeStrList(it.accept, 20, 200) || [term],
    note: limitStr(it.note, 2000)
  };
}
function loadCustom(){
  try {
    var o = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]');
    if (!Array.isArray(o)) return [];
    return o.map(function(it){ return sanitizeItem(it); }).filter(Boolean);
  } catch (e) { return []; }
}
var customItems = loadCustom();
var ITEMS = DATA.items.concat(customItems);
var MAP = {};
ITEMS.forEach(function(it, i){ it.idx = i; MAP[it.id] = it; });
function saveCustom(){
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(customItems)); } catch (e) {}
}
function slugOf(term){
  var slug = term.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'item';
}
/* 把词条并入 ITEMS/MAP；preserveId 时保留原 id（导入进度用），返回实际新增数 */
function mergeCustomItems(list, sourceTitle, preserveId){
  var seen = {};
  ITEMS.forEach(function(it){ seen[it.term.toLowerCase()] = true; });
  var added = 0;
  (list || []).forEach(function(raw){
    var it = sanitizeItem(raw, sourceTitle, preserveId);
    if (!it) return;
    var key = it.term.toLowerCase();
    if (seen[key]) return;
    if (!preserveId || !it.id || MAP[it.id]) {
      do {
        it.id = 'ai-' + slugOf(it.term) + '-' + Math.random().toString(36).slice(2, 6);
      } while (MAP[it.id]);
    }
    seen[key] = true;
    it.idx = ITEMS.length;
    ITEMS.push(it);
    customItems.push(it);
    MAP[it.id] = it;
    if (typeof S !== 'undefined' && S && S.items && !S.items[it.id]) {
      S.items[it.id] = { st: '生', due: today(), reps: 0, last: null };
    }
    added++;
  });
  if (added) saveCustom();
  return added;
}

function isCustom(id){ return customItems.some(function(it){ return it.id === id; }); }
function deleteCustomItem(id, alsoNotes){
  var idx = -1;
  customItems.forEach(function(it,i){ if (it.id === id) idx = i; });
  if (idx < 0) return false;
  var term = customItems[idx].term;
  customItems.splice(idx,1);
  ITEMS = ITEMS.filter(function(it){ return it.id !== id; });
  ITEMS.forEach(function(it,i){ it.idx = i; });
  delete MAP[id];
  if (typeof S !== 'undefined' && S && S.items) delete S.items[id];
  saveCustom();
  if (typeof save === 'function') save();
  if (alsoNotes && window.NOTES && window.NOTES.removeByTerm) window.NOTES.removeByTerm(term);
  if (typeof renderAllTabs === 'function') renderAllTabs();
  return true;
}
var KEY = 'bcz_progress_v1';
var INTERVAL = { '生': 1, '半熟': 3 };
var OK_SEQ = [7, 14, 30, 60, 90];   // 连续「熟」间隔递增，封顶 90 天
function intervalFor(prevStreak, st){
  if (st === '熟') {
    var streak = (prevStreak || 0) + 1;
    return { days: OK_SEQ[Math.min(streak - 1, OK_SEQ.length - 1)], streak: streak };
  }
  return { days: INTERVAL[st] || 1, streak: 0 };
}
var ST_CLASS = { '生': 'new', '半熟': 'half', '熟': 'ok' };

/* ---------- 日期工具 ---------- */
function pad(n){ return n < 10 ? '0' + n : '' + n; }
function fmt(d){ return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function today(){ return fmt(new Date()); }
function addDays(s, n){
  var p = s.split('-');
  var d = new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0);
  d.setDate(d.getDate() + n);
  return fmt(d);
}
function daysBetween(a, b){
  var pa = a.split('-'), pb = b.split('-');
  var da = Date.UTC(+pa[0], +pa[1] - 1, +pa[2]);
  var db = Date.UTC(+pb[0], +pb[1] - 1, +pb[2]);
  return Math.round((db - da) / 86400000);
}
var WEEK = ['周日','周一','周二','周三','周四','周五','周六'];

/* ---------- 状态存取 ---------- */
function fresh(){
  var items = {};
  ITEMS.forEach(function(it){ items[it.id] = { st: '生', due: today(), reps: 0, last: null }; });
  return { v: 1, items: items, log: {}, streak: { last: null, days: 0 }, showIpa: true, hidden: [] };
}
var ST_OK = ['生', '半熟', '熟'];
/* 清洗进度对象（导入备份与本地存储共用）；返回 {state, dropped}，dropped 为丢弃的非法条目数 */
function sanitizeProgress(o){
  var dropped = 0;
  var items = {};
  var src = (o && typeof o.items === 'object' && o.items) || {};
  Object.keys(src).forEach(function(id){
    if (!validId(id)) { dropped++; return; }
    var r = src[id] || {};
    items[id] = {
      st: ST_OK.indexOf(r.st) >= 0 ? r.st : '生',
      due: validDateStr(r.due) ? r.due : today(),
      reps: clampCount(r.reps),
      streak: clampCount(r.streak),
      last: validDateStr(r.last) ? r.last : null
    };
  });
  ITEMS.forEach(function(it){
    if (!items[it.id]) items[it.id] = { st: '生', due: today(), reps: 0, last: null };
  });
  var log = {};
  var srcLog = (o && typeof o.log === 'object' && o.log) || {};
  Object.keys(srcLog).forEach(function(k){
    if (validDateStr(k)) log[k] = clampCount(srcLog[k]);
  });
  var srcStreak = (o && o.streak) || {};
  return {
    dropped: dropped,
    state: {
      v: 1,
      items: items,
      log: log,
      streak: {
        last: validDateStr(srcStreak.last) ? srcStreak.last : null,
        days: clampCount(srcStreak.days)
      },
      showIpa: !o || typeof o.showIpa !== 'boolean' ? true : o.showIpa,
      hidden: (Array.isArray(o && o.hidden) ? o.hidden : []).filter(function(id){
        return validId(id) && DATA.items.some(function(it){ return it.id === id; });
      }).slice(0, 500)
    }
  };
}
function load(){
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var o = JSON.parse(raw);
      if (o && o.items) return sanitizeProgress(o).state;
    }
  } catch (e) {}
  return fresh();
}
var S = load();
function isHidden(id){ return (S.hidden || []).indexOf(id) >= 0; }
function visibleItems(){ return ITEMS.filter(function(it){ return !isHidden(it.id); }); }
function save(){
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('本地存储不可用，进度可能无法保存'); }
}

/* ---------- 复习队列 ---------- */
function dueIds(){
  var t = today();
  var review = [], fresh = [];
  visibleItems().forEach(function(it){
    var r = S.items[it.id];
    if (r.reps > 0) { if (r.due <= t) review.push(it); }
    else fresh.push(it);
  });
  review.sort(function(a, b){
    var da = S.items[a.id].due, db = S.items[b.id].due;
    if (da !== db) return da < db ? -1 : 1;
    return a.idx - b.idx;
  });
  fresh.sort(function(a, b){ return a.idx - b.idx; });
  /* 复习优先；有到期复习时新词每轮最多 8 个，无复习时新词全上 */
  var cap = review.length ? 8 : fresh.length;
  return review.concat(fresh.slice(0, cap)).map(function(it){ return it.id; });
}
function counts(){
  var c = { '生': 0, '半熟': 0, '熟': 0 };
  visibleItems().forEach(function(it){ var st = S.items[it.id].st; if (c[st] != null) c[st]++; });
  return c;
}

/* ---------- 记分 ---------- */
function markStreak(){
  var t = today();
  if (S.streak.last === t) return;
  if (S.streak.last && daysBetween(S.streak.last, t) === 1) S.streak.days++;
  else S.streak.days = 1;
  S.streak.last = t;
}
function grade(id, st){
  var r = S.items[id];
  r.st = st;
  r.reps++;
  r.last = today();
  var iv = intervalFor(r.streak, st);
  r.streak = iv.streak;
  r.due = addDays(today(), iv.days);
  S.log[today()] = (S.log[today()] || 0) + 1;
  markStreak();
  save();
}

/* ---------- 小工具 ---------- */
function esc(s){
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function escRe(s){ return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function highlight(text, term){
  try {
    var re = new RegExp('(' + escRe(term) + ')', 'ig');
    return esc(text).replace(re, '<b>$1</b>');
  } catch (e) { return esc(text); }
}
function clozeHtml(item){
  var w = Math.max(64, Math.min(220, item.term.length * 9 + 16));
  var blank = '<span class="blank" style="min-width:' + w + 'px">' + esc(item.term) + '</span>';
  var big = esc(item.cloze).replace(/_{2,}/g, '\u0000');
  var parts = big.split('\u0000');
  return parts.join(blank);
}
function toast(msg){
  var el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(function(){ el.classList.remove('show'); }, Math.max(2500, 1200 + msg.length * 90));
}
var HAS_TTS = !!window.speechSynthesis;
function browserSpeak(text, rate){
  if (!HAS_TTS) { toast('这台设备不支持浏览器语音'); return; }
  try {
    var synth = window.speechSynthesis;
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = rate || 0.92;
    var voices = synth.getVoices() || [];
    var en = voices.filter(function(v){ return /^en[-_]/i.test(v.lang); });
    var pick = en.filter(function(v){ return /samantha|zira|google us english/i.test(v.name); })[0] || en[0];
    if (pick) u.voice = pick;
    u.onerror = function(){ toast('浏览器语音没出声，检查静音模式或填语音 key'); };
    synth.cancel();
    if (synth.paused) synth.resume();
    /* iOS: cancel 后立刻 speak 会被吞，隔一小拍再说 */
    setTimeout(function(){ synth.speak(u); }, 80);
  } catch (e) {}
}
if (HAS_TTS && window.speechSynthesis.onvoiceschanged !== undefined) {
  window.speechSynthesis.onvoiceschanged = function(){};
  window.speechSynthesis.getVoices();
}
/* AI 语音：共用一个 Audio 元素。点击时先在手势内播一小段静音解锁 iOS，
   fetch 拿到音频后换 src 再播；播放中再点任意朗读按钮就停掉。 */
var aiAudio = null;
var aiSeq = 0;
var SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
var loadingBtn = null;
function setBtnLoading(btn, on){
  if (on) {
    if (loadingBtn && loadingBtn !== btn) loadingBtn.classList.remove('loading');
    loadingBtn = btn || null;
    if (btn) btn.classList.add('loading');
  } else {
    if (btn) btn.classList.remove('loading');
    if (!btn || loadingBtn === btn) {
      if (loadingBtn) loadingBtn.classList.remove('loading');
      loadingBtn = null;
    }
  }
}
function speak(text, rate, btnEl, opts){
  if (aiAudio && !aiAudio.paused && !aiAudio.ended) {
    aiSeq++;
    aiAudio.pause();
    try { aiAudio.currentTime = 0; } catch (e) {}
    setBtnLoading(null, false);
    return;
  }
  var s = window.AI ? window.AI.settings() : null;
  var isWord = !/\s/.test(String(text).trim());
  if (isWord) rate = 0.92;   // 单个单词保持原速，不吃语速滑杆
  else if (opts && typeof opts.speed === 'number') rate = opts.speed;
  else if (s && typeof s.ttsSpeed === 'number') rate = s.ttsSpeed;
  var hasCred = s && window.AI.ttsCredential(s, opts);
  var ttsProv = (opts && opts.provider) || (s && s.ttsProvider);
  if (ttsProv === 'browser' || !hasCred || (!s.ttsOn && !(opts && opts.force))) {
    browserSpeak(text, rate); return;
  }
  if (HAS_TTS) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  if (!aiAudio) aiAudio = new Audio();
  var seq = ++aiSeq;
  setBtnLoading(btnEl || null, true);
  /* 缓存命中时很快出声，就不弹 toast 闪一下；等超过 600ms 才提醒 */
  var toastTimer = setTimeout(function(){
    if (seq === aiSeq) toast('语音合成中…');
  }, 600);
  var doneLoading = function(){
    clearTimeout(toastTimer);
    if (seq === aiSeq) setBtnLoading(btnEl || null, false);
  };
  aiAudio.src = SILENT_WAV;
  var unlock = aiAudio.play();
  if (unlock && unlock.catch) unlock.catch(function(){});
  window.AI.tts(text, rate || 0.92, opts).then(function(url){
    if (seq !== aiSeq) { doneLoading(); return; }
    aiAudio.src = url;
    aiAudio.onerror = function(){
      doneLoading();
      if (seq === aiSeq) { toast('音频播放失败，已用浏览器语音'); browserSpeak(text, rate); }
    };
    var played = aiAudio.play();
    if (played && played.then) played.then(doneLoading, function(){
      doneLoading();
      if (seq === aiSeq) toast('语音已备好，再点一次播放');
    });
    else doneLoading();
  }).catch(function(e){
    doneLoading();
    if (seq !== aiSeq) return;
    toast((e && e.message ? e.message : 'AI 语音失败') + '，已用浏览器语音');
    browserSpeak(text, rate);
  });
}

var SPEAK_SVG = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 1-2 3.7V8.3a4.5 4.5 0 0 1 2 3.7zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';

/* ============ 页面渲染 ============ */
function renderToday(){
  var now = new Date();
  var EW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var EM = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  document.getElementById('heroDate').textContent =
    EW[now.getDay()] + ' · ' + EM[now.getMonth()] + ' ' + now.getDate();
  var due = dueIds();
  var c = counts();
  // 旧版 PWA 可能仍有副标题。不要依赖某个版本的标题子节点来渲染队列。
  var oldLabel = document.querySelector('#tab-today .hero-meta');
  if (oldLabel) oldLabel.remove();
  var title = document.querySelector('#tab-today .big-title');
  if (title) {
    title.innerHTML = due.length
      ? '今天，<span id="todayCount">' + due.length + '</span> 条在等你。'
      : '今天复习完了。';
  }
  document.getElementById('btnStart').textContent = due.length ? '开始背诵 →' : '加练一轮 →';
  var date = today();
  var overdue = due.filter(function(id){ return S.items[id].due < date; }).length;
  document.getElementById('sNew').textContent = c['生'];
  document.getElementById('sHalf').textContent = c['半熟'];
  document.getElementById('sOk').textContent = c['熟'];
  document.getElementById('streakNum').textContent = S.streak.days;

  var box = document.getElementById('queueList');
  if (!due.length) {
    box.innerHTML = '<div class="quiet-state">' + window.DECOR_LAZY.img('cleared') + '已全部复习完毕</div>';
    window.DECOR_LAZY.hydrate(box);
  } else {
    box.innerHTML = due.slice(0, 6).map(function(id){
      var it = MAP[id], r = S.items[id];
      return '<div class="queue-item" data-open="' + esc(id) + '">' +
        '<span class="dot ' + (ST_CLASS[r.st] || 'new') + '"></span>' +
        '<span class="qt">' + esc(it.term) + '</span>' +
        '<span class="tag">' + esc(it.type) + '</span></div>';
    }).join('');
    box.querySelectorAll('[data-open]').forEach(function(el){
      el.addEventListener('click', function(){ startSession('card', [el.getAttribute('data-open')]); });
    });
  }
  document.getElementById('queueHint').textContent = due.length
    ? '共 ' + due.length + ' 条' + (overdue ? ' · ' + overdue + ' 条逾期' : '')
    : '';
  var done = S.log[today()] || 0;
  document.getElementById('todayFoot').innerHTML = done
    ? '今天已经背了 <b style="color:var(--sage)">' + done + '</b> 条'
    : '生词 1 天后复习 · 半熟 3 天 · 熟 7 天起，连续答熟越拉越长';
  if (window.ART) window.ART.renderHomeEntry();
}

var FILTERS = [['all','全部'],['生','生'],['半熟','半熟'],['熟','熟']];
var curFilter = 'all';
var curQuery = '';
function renderFilters(){
  document.getElementById('filterBar').innerHTML = FILTERS.map(function(f){
    return '<button class="chip' + (curFilter === f[0] ? ' on' : '') + '" data-f="' + f[0] + '">' + f[1] + '</button>';
  }).join('');
  document.getElementById('filterBar').querySelectorAll('[data-f]').forEach(function(b){
    b.addEventListener('click', function(){ curFilter = b.getAttribute('data-f'); renderFilters(); renderAll(); });
  });
}
function matches(it){
  if (curFilter !== 'all' && S.items[it.id].st !== curFilter) return false;
  if (!curQuery) return true;
  var q = curQuery.toLowerCase();
  return (it.term + ' ' + it.cn + ' ' + it.en + ' ' + it.tags.join(' ') + ' ' + it.note).toLowerCase().indexOf(q) >= 0;
}
function renderAll(){
  var list = visibleItems().filter(matches);
  var box = document.getElementById('allList');
  if (!list.length) {
    box.innerHTML = '<div class="quiet-state">' + window.DECOR_LAZY.img('unmatched') + '没有匹配的词条</div>';
    window.DECOR_LAZY.hydrate(box);
  } else {
    box.innerHTML = list.map(function(it){
      var r = S.items[it.id];
      return '<div class="list-item" data-id="' + esc(it.id) + '">' +
        '<div class="list-head">' +
          '<span class="dot ' + (ST_CLASS[r.st] || 'new') + '" style="margin-top:1px"></span>' +
          '<span class="term" style="flex:1">' + esc(it.term) + ' <span class="ipa" style="font-weight:400;font-size:14px;color:var(--muted)">' + esc(it.ipa) + '</span>' +
            '<span class="cn">' + esc(it.cn) + '</span></span>' + speakBtn(it.term) +
          '<button class="item-del" data-item-del="' + esc(it.id) + '" aria-label="删除词条">×</button>' +
        '</div>' +
        '<div class="list-body">' +
          '<p><span class="k">英文</span>' + esc(it.en) + '</p>' +
          '<p><span class="k">例句</span>' + highlight(it.ex, it.term) + '</p>' +
          '<p><span class="k">备注</span>' + esc(it.note) + '</p>' +
          '<p><span class="k">状态</span>' + esc(r.st) + ' · 下次 ' + esc(r.due) + ' · 已复习 ' + clampCount(r.reps) + ' 次</p>' +
        '</div></div>';
    }).join('');
  }
  box.querySelectorAll('.list-item').forEach(function(el){
    el.addEventListener('click', function(){ el.classList.toggle('open'); });
  });
  box.querySelectorAll('[data-say]').forEach(function(b){
    b.addEventListener('click', function(e){
      e.stopPropagation();
      speak(b.getAttribute('data-say'), undefined, b);
    });
  });
  box.querySelectorAll('[data-item-del]').forEach(function(b){
    b.addEventListener('click', function(e){
      e.stopPropagation();
      var it = MAP[b.getAttribute('data-item-del')];
      if (!it) return;
      if (isCustom(it.id)) {
        if (!confirm('删除词条「' + it.term + '」？对应笔记和高亮也会一起删。')) return;
        deleteCustomItem(it.id, true);
      } else {
        if (!confirm('删除内置词条「' + it.term + '」？之后可在词条页底部恢复。')) return;
        if (!S.hidden) S.hidden = [];
        if (S.hidden.indexOf(it.id) < 0) S.hidden.push(it.id);
        save();
        renderAllTabs();
      }
      toast('已删除');
    });
  });
  document.getElementById('allFoot').innerHTML = '共 ' + visibleItems().length + ' 条 · 当前显示 ' + list.length + ' 条' +
    ((S.hidden && S.hidden.length) ? ' · <button class="link-btn" id="btnRestoreHidden" style="font-size:12.5px">恢复内置词条（' + S.hidden.length + '）</button>' : '');
  var rb = document.getElementById('btnRestoreHidden');
  if (rb) rb.addEventListener('click', function(){
    S.hidden = [];
    save();
    renderAllTabs();
    toast('内置词条已恢复');
  });
}
function renderGrammar(){
  var g = GRAM;
  var html = '<div class="card g-card">' + window.DECOR_LAZY.img('grammar','grammar-art') +
    '<h3>' + esc(g.title) + '</h3>' +
    '<p class="intro">' + esc(g.intro) + '</p>' +
    g.rows.map(function(r){
      return '<div class="g-row"><span class="h">' + esc(r[0]) + '</span>' +
        '<span class="f">' + esc(r[1]) + '</span>' +
        '<span class="e">' + esc(r[2]) + '</span></div>';
    }).join('') + '</div>';
  html += '<div class="card g-card"><h3>三个高频错误</h3>' +
    g.errors.map(function(e){
      return '<div class="g-err"><span class="good">' + esc(e[0]) + ' ✓</span>' +
        '<span class="bad">' + esc(e[1]) + ' ✗</span></div>';
    }).join('') + '</div>';
  html += '<div class="tipbox">一句话记法：' + esc(g.tip) + '</div>';
  html += '<div class="foot">配套词条：50,000-word、30-day、1,667 都在「全部」里</div>';
  document.getElementById('grammarBox').innerHTML = html;
  window.DECOR_LAZY.hydrate(document.getElementById('grammarBox'));
}
function renderMe(){
  var c = counts();
  var total = Math.max(1, visibleItems().length);
  var bar = document.getElementById('distBar');
  bar.innerHTML = '<i style="width:' + (c['生'] / total * 100) + '%;background:var(--accent)"></i>' +
    '<i style="width:' + (c['半熟'] / total * 100) + '%;background:var(--amber)"></i>' +
    '<i style="width:' + (c['熟'] / total * 100) + '%;background:var(--sage)"></i>';
  document.getElementById('distLegend').innerHTML =
    '<span><b style="background:var(--accent)"></b>生 ' + c['生'] + '</span>' +
    '<span><b style="background:var(--amber)"></b>半熟 ' + c['半熟'] + '</span>' +
    '<span><b style="background:var(--sage)"></b>熟 ' + c['熟'] + '</span>';
  var reps = 0;
  visibleItems().forEach(function(it){ reps += S.items[it.id].reps; });
  document.getElementById('mDue').textContent = dueIds().length;
  document.getElementById('mToday').textContent = S.log[today()] || 0;
  document.getElementById('mReps').textContent = reps;
  document.getElementById('mStreak').textContent = S.streak.days + ' 天';
  document.getElementById('ipaState').textContent = S.showIpa ? '开' : '关';
}
function renderAllTabs(){
  renderToday();
  renderAll();
  renderMe();
}

/* ============ 背诵会话 ============ */
var ses = null;
var sessionEl = document.getElementById('session');
function shuffle(a){
  for (var i = a.length - 1; i > 0; i--){
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function startSession(mode, ids, practice){
  var queue = ids ? ids.slice() : dueIds();
  var extra = false;
  if (!queue.length) {
    queue = shuffle(visibleItems().map(function(it){ return it.id; }));
    extra = true;
  }
  if (mode === 'spell') queue = shuffle(queue);
  ses = { mode: mode, queue: queue, idx: 0, extra: extra, revealed: false,
          stat: { '生': 0, '半熟': 0, '熟': 0 }, right: 0, wrong: 0 };
  ses.total = queue.length;
  if (mode === 'card') ses.deck = shuffle(Array.from({length:12}, function(_,i){ return i; }));
  ses.practice = !!practice;
  ses.seen = new Set();
  ses.weak = new Set(practice ? queue : []);
  sessionEl.classList.toggle('review', mode === 'card');
  sessionEl.classList.add('open');
  document.body.style.overflow = 'hidden';
  renderSes();
}
function closeSes(){
  if (ses && ses.cardObserver) ses.cardObserver.disconnect();
  sessionEl.classList.remove('open');
  document.body.style.overflow = '';
  ses = null;
  renderAllTabs();
}
document.getElementById('sClose').addEventListener('click', closeSes);
function sesHeader(){
  var n = ses.total;
  var done = ses.mode === 'card' && !ses.practice ? ses.seen.size : ses.idx;
  var p = n ? (done / n * 100) : 0;
  document.getElementById('sProgress').style.width = p + '%';
  document.getElementById('sCount').textContent = Math.min(done + (ses.seen.has(ses.queue[ses.idx]) ? 0 : 1), n) + '/' + n;
}
function renderSes(){
  if (ses.cardObserver) ses.cardObserver.disconnect();
  if (ses.idx >= ses.queue.length) { renderDone(); return; }
  sesHeader();
  ses.revealed = false;
  var it = MAP[ses.queue[ses.idx]];
  document.getElementById('sBody').innerHTML = (ses.mode === 'spell' ? spellFace(it) : cardFace(it));
  document.getElementById('sFoot').innerHTML = (ses.mode === 'spell' ? spellFoot() : cardFoot());
  bindSes(it);
  var body = document.getElementById('sBody');
  body.scrollTop = 0;
}
function ipaLine(it){
  if (!S.showIpa || !it.ipa || it.ipa === '—') return '';
  return '<div class="ipa">' + esc(it.ipa) + '</div>';
}
function speakBtn(text){
  if (!HAS_TTS) return '';
  return '<button class="speak" data-say="' + esc(text.replace(/"/g, '')) + '" aria-label="朗读">' + SPEAK_SVG + '</button>';
}
var recallModes = {en:'看英忆中', cn:'看中忆英', gap:'语境填空'};
var recallMode = 'en';
try {
  var pref = localStorage.getItem('bcz_recall');
  if (Object.prototype.hasOwnProperty.call(recallModes, pref)) recallMode = pref;
} catch (e) {}

function cardFace(it){
  var target = new RegExp('(^|[^a-z0-9])' + escRe(it.term) + '(?=$|[^a-z0-9])','ig');
  var gap = it.cloze || '';
  if (!/_{2,}/.test(gap)) gap = (it.ex || '').replace(target, '$1____');
  var hasGap = /_{2,}/.test(gap) && /[a-z]/i.test(gap) && !target.test(gap);
  var mode = recallMode;
  if (mode === 'gap' && !hasGap) mode = it.cn ? 'cn' : 'en';
  if (mode === 'cn' && !it.cn) mode = 'en';
  var modes = Object.keys(recallModes).map(function(key){
    var unavailable = (key === 'gap' && !hasGap) || (key === 'cn' && !it.cn);
    return '<button data-recall="'+key+'" aria-pressed="'+(mode===key)+'"'+
      (unavailable ? ' disabled' : '')+'>'+recallModes[key]+'</button>';
  }).join('');
  var prompt = mode === 'gap' ? '<div class="recall-gap">'+esc(gap).replace(/_{2,}/g,'<span>____</span>')+'</div>' :
    mode === 'cn' ? '<div class="recall-cn">'+esc(it.cn)+'</div>' : cardWord(it);
  var card = ses.deck[ses.idx % ses.deck.length];
  var series = 'ABC'[Math.floor(card / 4)];
  return '<div class="recall-modes" role="group" aria-label="回忆方式">'+modes+'</div>'+
    '<article class="review-sheet" data-series="'+series+'" data-card="'+series+(card%4+1)+'">'+
      '<div class="review-front">'+prompt+'</div></article>';
}
function cardWord(it){
  return '<div class="word'+(it.term.length>16?' long':'')+'">'+esc(it.term)+speakBtn(it.term)+'</div>'+ipaLine(it);
}
function cardFoot(){
  return '<button class="btn btn-primary reveal-btn" id="btnReveal">✧　'+
    (ses.practice || ses.seen.has(ses.queue[ses.idx]) ? '本轮回练 · ' : '')+'轻触牌面翻卡　✧</button>';
}
function cardGrades(it){
  if (ses.practice || ses.seen.has(it.id)) {
    return '<div class="grade show" id="gradeBox"><button class="g1" data-retry="keep">还不熟</button>'+
      '<button class="g3" data-retry="clear">想起来了</button></div>';
  }
  return '<div class="grade show" id="gradeBox">' +
    '<button class="g1" data-st="生"><b>生</b><small>稍后再练 · 明天</small></button>' +
    '<button class="g2" data-st="半熟"><b>半熟</b><small>轮末再练 · 3 天</small></button>' +
    '<button class="g3" data-st="熟"><b>熟</b><small>'+intervalFor(S.items[it.id].streak,'熟').days+' 天后</small></button></div>';
}
function answerHtml(it){
  return '<div class="review-meta"><span>'+esc(it.type)+'</span>'+
    '<span>'+esc(it.tc)+'</span></div>'+
    '<div class="answer">'+cardWord(it)+'<div class="cn">'+esc(it.cn)+'</div>'+
    (it.en ? '<div class="en">'+esc(it.en)+'</div>' : '')+
    '<div class="card-rule" aria-hidden="true"></div>'+
    (it.ex ? '<div class="ex">'+highlight(it.ex,it.term)+speakBtn(it.ex)+'</div>' : '')+
    (it.note ? '<div class="note">'+esc(it.note)+'</div>' : '')+
    '<div class="review-ai"></div>'+
    '<div class="meta">'+esc(it.tags.join(' / '))+' · 已复习 '+S.items[it.id].reps+' 次</div></div>';
}
function bindCardAI(box,it){
  function paint(data){
    var fields = [['translation','原句译文'],['sense','语境释义'],['pattern','常用搭配'],
      ['example','换个场景'],['exampleCn',''],['tip','记忆提示']];
    box.innerHTML = '<div class="review-ai-title">AI 讲解</div>'+fields.map(function(pair){
      var value = data[pair[0]];
      return value ? '<div>'+(pair[1]?'<strong>'+pair[1]+'</strong>':'')+esc(value)+'</div>' : '';
    }).join('');
  }
  var hit = AI.cachedCard(it);
  if (hit) { paint(hit); return; }
  box.innerHTML = '<button type="button">✧　AI 讲解</button><div role="status"></div>';
  var btn = box.querySelector('button');
  btn.onclick = function(){
    btn.disabled = true;
    btn.textContent = '正在讲解…';
    box.lastChild.textContent = '';
    AI.explainCard(it).then(function(data){
      if (!box.isConnected) return;
      paint(data);
      box.scrollIntoView({block:'nearest'});
    }).catch(function(err){
      btn.disabled = false;
      btn.textContent = '重新获取讲解';
      box.lastChild.textContent = err.message || '暂时无法获取讲解';
    });
  };
}
function bindCard(it){
  var sheet = document.querySelector('#sBody .review-sheet');
  var frontHtml = sheet.innerHTML;
  var isChinese = !!sheet.querySelector('.recall-cn');
  function fitPrompt(){
    var front = sheet.querySelector('.review-front');
    if (!front || !front.isConnected) return;
    front.classList.remove('extended');
    for (var size = isChinese ? 18 : 30; size >= 16; size -= isChinese ? 1 : 2) {
      front.style.fontSize = size + 'px';
      if (front.scrollHeight <= front.clientHeight) return;
    }
    // 长例句使用可滚动的纸面，保留可读字号。
    front.classList.add('extended');
  }
  fitPrompt();
  if (document.fonts) document.fonts.ready.then(fitPrompt);
  if (window.ResizeObserver) {
    var observer = new ResizeObserver(fitPrompt);
    observer.observe(sheet);
    ses.cardObserver = observer;
  }
  function bindSay(){
    sheet.querySelectorAll('[data-say]').forEach(function(btn){
      btn.onclick = function(){ speak(btn.dataset.say, undefined, btn); };
    });
  }
  bindSay();
  document.querySelectorAll('#sBody [data-recall]').forEach(function(btn){
    btn.onclick = function(){
      recallMode = btn.dataset.recall;
      try { localStorage.setItem('bcz_recall',recallMode); } catch (e) {}
      renderSes();
    };
  });
  var graded = false;
  function flipAnim(){
    sheet.classList.remove('flip-anim');
    void sheet.offsetWidth;
    sheet.classList.add('flip-anim');
  }
  function reveal(){
    if (ses.revealed) return;
    ses.revealed = true;
    sheet.classList.add('revealed');
    flipAnim();
    sheet.innerHTML = '<div class="review-scroll" tabindex="0" role="region" aria-label="词条讲解">'+answerHtml(it)+'</div>';
    bindSay();
    bindCardAI(sheet.querySelector('.review-ai'),it);
    if (!graded) {
      graded = true;
      document.getElementById('sFoot').innerHTML = cardGrades(it);
      document.getElementById('gradeBox').onclick = function(e){
        var btn = e.target.closest('button');
        if (!btn) return;
        var st = btn.dataset.st;
        // 每个词每轮仅首次评分写入长期进度，回练不重复计分。
        if (st) {
          grade(it.id,st);
          ses.seen.add(it.id);
          ses.stat[st]++;
          if (st !== '熟') {
            ses.weak.add(it.id);
            var pos = st === '生' ? ses.idx + 4 : ses.queue.length;
            ses.queue.splice(pos,0,it.id);
          }
        } else if (btn.dataset.retry === 'clear') {
          ses.weak.delete(it.id);
        }
        ses.idx++;
        renderSes();
      };
    }
  }
  function unreveal(){
    if (!ses.revealed) return;
    ses.revealed = false;
    sheet.classList.remove('revealed');
    flipAnim();
    sheet.innerHTML = frontHtml;
    bindSay();
    fitPrompt();
  }
  document.getElementById('btnReveal').onclick = reveal;
  sheet.onclick = function(e){
    if (e.target.closest('button') || String(window.getSelection())) return;
    if (ses.revealed) unreveal(); else reveal();
  };
}
function spellFace(it){
  return '<div class="face card">' +
    '<div class="kind">' + esc(it.type) + ' · 拼写自测</div>' +
    '<div class="cn" style="font-size:20px;font-weight:650;line-height:1.6">' + esc(it.cn) + '</div>' +
    '<div class="hint">' + clozeHtml(it) + '</div>' +
    '</div>' +
    '<div class="spell-wrap">' +
      '<input class="spell-input" id="spellInput" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="写出英文表达">' +
      '<div class="spell-result" id="spellResult"></div>' +
    '</div>';
}
function spellFoot(){
  return '<button class="btn btn-primary reveal-btn" id="btnCheck">检查</button>';
}
function norm(s){
  return String(s).toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[.,!?;:\"()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function isRight(it, input){
  var v = norm(input);
  if (!v) return false;
  var ok = false;
  it.accept.forEach(function(a){ if (norm(a) === v) ok = true; });
  return ok || norm(it.term) === v;
}
function bindSes(it){
  if (ses.mode === 'card') {
    bindCard(it);
  } else {
    var input = document.getElementById('spellInput');
    var check = document.getElementById('btnCheck');
    var submitted = false;
    function submit(){
      if (submitted) { ses.idx++; renderSes(); return; }
      var val = input.value;
      var ok = isRight(it, val);
      submitted = true;
      var box = document.getElementById('spellResult');
      box.className = 'spell-result show ' + (ok ? 'right' : 'wrong');
      box.innerHTML = ok
        ? '<b>✓ 正确</b>　' + esc(it.term) + '<br><span style="opacity:.75">' + esc(it.cn) + '</span>'
        : '<b>✗ 差一点</b>　正确答案：' + esc(it.term) + '<br><span style="opacity:.75">' + esc(it.cn) + '</span>';
      var cur = S.items[it.id].st;
      if (ok) {
        ses.right++;
        var up = cur === '生' ? '半熟' : '熟';
        grade(it.id, up);
        ses.stat[up]++;
        speak(it.term);
      } else {
        ses.wrong++;
        grade(it.id, '生');
        ses.stat['生']++;
      }
      check.textContent = '下一条';
      input.disabled = true;
    }
    check.addEventListener('click', submit);
    input.addEventListener('keydown', function(e){
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    });
    setTimeout(function(){ input.focus(); }, 220);
  }
}
function renderDone(){
  document.getElementById('sProgress').style.width = '100%';
  var st = ses.stat;
  var total = ses.total;
  document.getElementById('sCount').textContent = ses.total + '/' + ses.total;
  document.getElementById('sBody').scrollTop = 0;
  var body;
  if (ses.mode === 'spell') {
    body = '<div class="done">' +
      window.DECOR_LAZY.img('spell','done-art') + '<h2>本轮拼写完成</h2>' +
      '<p>' + (ses.extra ? '今天没有到期词条，这是加练的一轮' : '共练了 ' + total + ' 条') + '</p>' +
      '<div class="nums">' +
        '<div><b style="color:var(--sage)">' + ses.right + '</b><span>正确</span></div>' +
        '<div><b style="color:var(--danger)">' + ses.wrong + '</b><span>错误</span></div>' +
        '<div><b>' + Math.round(ses.right / Math.max(1, ses.right + ses.wrong) * 100) + '%</b><span>正确率</span></div>' +
      '</div>' +
      '<div class="acts"><button class="btn btn-ghost" id="btnDoneBack" style="flex:1">返回首页</button>' +
        '<button class="btn btn-primary" id="btnDoneAgain" style="flex:1">再练一轮</button></div>' +
      '</div>';
  } else {
    var retries = ses.practice ? total : st['生'] + st['半熟'];
    body = '<div class="done">' +
      window.DECOR_LAZY.img('review','done-art') + '<h2>本轮完成</h2>' +
      '<p>共练了 ' + total + ' 个词条' +
      (ses.practice ? ' · 回练不重复计分' : ' · 已安排下次复习') + '</p>' +
      (ses.practice ? '' : '<div class="nums">' +
        '<div><b>' + st['生'] + '</b><span>生</span></div>' +
        '<div><b>' + st['半熟'] + '</b><span>半熟</span></div>' +
        '<div><b>' + st['熟'] + '</b><span>熟</span></div></div>') +
      (retries ? '<p>回练了 ' + retries + ' 条，想起了 ' + (retries - ses.weak.size) + ' 条</p>' : '') +
      (ses.weak.size ? '<button class="btn btn-ghost" id="retryWeak">重温还不熟的 ' + ses.weak.size + ' 条</button>'
        : retries ? '' : '<p>这一轮都想起来了。</p>') +
      '<div class="acts"><button class="btn btn-ghost" id="btnDoneBack" style="flex:1">返回首页</button>' +
        '<button class="btn btn-primary" id="btnDoneAgain" style="flex:1">再来一轮</button></div>' +
      '</div>';
  }
  document.getElementById('sBody').innerHTML = body;
  window.DECOR_LAZY.hydrate(document.getElementById('sBody'));
  document.getElementById('sFoot').innerHTML = '<div style="text-align:center;font-size:13px;color:var(--muted)">已连续打卡 ' + clampCount(S.streak.days) + ' 天</div>';
  var retry = document.getElementById('retryWeak');
  if (retry) retry.onclick = function(){ startSession('card', Array.from(ses.weak), true); };
  document.getElementById('btnDoneBack').addEventListener('click', closeSes);
  document.getElementById('btnDoneAgain').addEventListener('click', function(){
    var mode = ses.mode;
    closeSes();
    startSession(mode);
  });
}

/* ============ 导航与按钮 ============ */
function switchTab(name){
  document.querySelectorAll('.tab').forEach(function(t){ t.classList.remove('active'); });
  document.getElementById('tab-' + name).classList.add('active');
  document.querySelectorAll('#tabbar button').forEach(function(b){
    b.classList.toggle('on', b.getAttribute('data-tab') === name);
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (name === 'me') renderMe();
  if (name === 'today') renderToday();
  if (name === 'articles' && window.ART) window.ART.renderList();
  if (location.hash !== '#/' + name) {
    try { history.replaceState(null, '', '#/' + name); } catch (e) { location.hash = '#/' + name; }
  }
}
function applyHash(){
  var h = (location.hash || '').replace('#/', '').replace('#', '');
  if (['today', 'articles', 'list', 'grammar', 'me'].indexOf(h) >= 0) switchTab(h);
}
document.querySelectorAll('#tabbar button').forEach(function(b){
  b.addEventListener('click', function(){ switchTab(b.getAttribute('data-tab')); });
});
document.getElementById('btnStart').addEventListener('click', function(){ startSession('card'); });
var btnGrammar = document.getElementById('btnGrammar');
if (btnGrammar) btnGrammar.addEventListener('click', function(){ switchTab('grammar'); });
document.getElementById('btnSpell').addEventListener('click', function(){ startSession('spell'); });
document.getElementById('searchInput').addEventListener('input', function(e){
  curQuery = e.target.value.trim();
  renderAll();
});
document.getElementById('btnIpa').addEventListener('click', function(){
  S.showIpa = !S.showIpa;
  save();
  renderMe();
  toast(S.showIpa ? '卡片显示音标' : '卡片隐藏音标');
});
document.getElementById('btnExport').addEventListener('click', function(){
  var payload = { app: '30天英语背诵', exported: new Date().toISOString(), data: S,
    custom: customItems,
    notes: (window.NOTES ? window.NOTES.dump() : []),
    arts: (window.ART ? window.ART.dump() : []) };
  var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '背诵进度-' + today() + '.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  toast('已导出，可保存到云盘备用');
});
var fileInput = document.createElement('input');
fileInput.type = 'file';
fileInput.className = 'prog-file-input';
fileInput.accept = '.json,application/json';
fileInput.style.display = 'none';
document.body.appendChild(fileInput);
document.getElementById('btnImport').addEventListener('click', function(){ fileInput.click(); });
fileInput.addEventListener('change', function(){
  var f = fileInput.files && fileInput.files[0];
  if (!f) return;
  var reader = new FileReader();
  reader.onload = function(){
    try {
      var o = JSON.parse(reader.result);
      var d = o.data || o;
      if (!d || !d.items || typeof d.items !== 'object') throw new Error('bad');
      var dropped = 0;
      if (Array.isArray(o.custom)) {
        dropped += o.custom.filter(function(it){
          return it && it.id != null && !validId(it.id);
        }).length;
        mergeCustomItems(o.custom, null, true);
      }
      var cleaned = sanitizeProgress(d);
      dropped += cleaned.dropped;
      S = cleaned.state;
      save();
      renderAllTabs();
      if (Array.isArray(o.notes) && window.NOTES) {
        var nm = window.NOTES.merge(o.notes);
        if (nm && typeof nm.dropped === 'number') dropped += nm.dropped;
      }
      if (o.arts && window.ART && o.arts.length) dropped += window.ART.load(o.arts) || 0;
      toast(dropped ? '进度已导入（' + dropped + ' 条不合规数据已丢弃）' : '进度已导入');
    } catch (e) { toast('文件格式不对，导入失败'); }
    fileInput.value = '';
  };
  reader.readAsText(f);
});
var resetArmed = false;
document.getElementById('btnReset').addEventListener('click', function(){
  var b = this.querySelector('span');
  if (!resetArmed) {
    resetArmed = true;
    b.textContent = '再点一次确认清空';
    setTimeout(function(){ if (resetArmed){ resetArmed = false; b.textContent = '清空全部进度'; } }, 4000);
    return;
  }
  S = fresh();
  save();
  resetArmed = false;
  b.textContent = '清空全部进度';
  renderAllTabs();
  toast('进度已清空，全部词条回到「生」');
});

/* ---------- AI 设置 ---------- */
var AI_VOICES = {
  browser: [['system', '系统语音']],
  openai: [
    ['nova', 'Nova（女声 · 默认）'], ['coral', 'Coral（女声）'],
    ['shimmer', 'Shimmer（女声）'], ['sage', 'Sage（女声）'],
    ['onyx', 'Onyx（男声）'], ['echo', 'Echo（男声）'],
    ['ash', 'Ash（男声）'], ['ballad', 'Ballad（男声）'],
    ['alloy', 'Alloy（中性）'], ['fable', 'Fable（中性）'],
    ['verse', 'Verse（中性）'], ['marin', 'Marin（中性）'],
    ['cedar', 'Cedar（中性）']
  ]
};
/* 未保存的音色选择，来回切换不丢 */
var aiVoiceDraft = { browser: 'system', openai: 'nova' };
function renderAiVoiceOptions(provider, selected){
  var voice = document.getElementById('aiVoice');
  if (!voice) return;
  var list = AI_VOICES[provider] || AI_VOICES.openai;
  voice.innerHTML = list.map(function(v){
    return '<option value="' + esc(v[0]) + '">' + esc(v[1]) + '</option>';
  }).join('');
  voice.value = selected;
  if (voice.value !== selected) voice.value = list[0][0];
  aiVoiceDraft[provider] = voice.value;
}
/* 按使用方式 / AI 服务 / 语音服务显隐设置行。
   语音和 AI 可能不是同一家：某家的 key 行只要任一处需要就显示。 */
function syncAiSettingsUI(){
  var mode = document.getElementById('aiMode').value === 'byok' ? 'byok' : 'owner';
  var aiProvider = document.getElementById('aiProvider').value;
  var ttsProvider = document.getElementById('aiTtsProvider').value;
  var byok = mode === 'byok';
  function show(id, on){
    var el = document.getElementById(id);
    if (el) el.style.display = on ? '' : 'none';
  }
  show('aiProviderRow', byok);
  show('aiModelRow', !byok || aiProvider === 'deepseek');
  show('aiOaModelRow', byok && aiProvider === 'openai');
  show('aiCustomBaseRow', byok && aiProvider === 'custom');
  show('aiCustomModelRow', byok && aiProvider === 'custom');
  show('aiCustomKeyRow', byok && aiProvider === 'custom');
  show('aiDsKeyRow', byok && aiProvider === 'deepseek');
  show('aiOaKeyRow', byok && (aiProvider === 'openai' || ttsProvider === 'openai'));
  show('aiCodeRow', !byok);
  var hint = document.getElementById('aiHint');
  if (hint) hint.textContent = byok
    ? '自带 key 模式：key 只存在这台设备的浏览器里，AI 和语音都直连官方接口，不经过本站服务器，用你自己的余额。'
    : 'AI 讲解、生词提取、智能清洗走 DeepSeek；语音走 OpenAI。访问码只存在这台设备上。';
}
function fillAiSettings(){
  if (!window.AI) return;
  var s = window.AI.settings();
  var sel = document.getElementById('aiModel');
  var code = document.getElementById('aiCode');
  var provider = document.getElementById('aiTtsProvider');
  var ttsState = document.getElementById('aiTtsState');
  document.getElementById('aiMode').value = s.mode;
  document.getElementById('aiProvider').value = s.aiProvider;
  document.getElementById('aiDsKey').value = s.dsKey;
  document.getElementById('aiOaKey').value = s.oaKey;
  document.getElementById('aiCustomBase').value = s.customBase;
  document.getElementById('aiCustomKey').value = s.customKey;
  document.getElementById('aiCustomModel').value = s.customModel;
  var oaModel = document.getElementById('aiOaModel');
  oaModel.value = s.oaModel;
  if (oaModel.value !== s.oaModel) oaModel.value = 'gpt-4o-mini';
  if (sel) sel.value = s.model;
  if (code) code.value = s.code;
  aiVoiceDraft.openai = s.voiceOa;
  if (provider) provider.value = s.ttsProvider;
  var speed = document.getElementById('aiSpeed');
  var speedVal = document.getElementById('aiSpeedVal');
  if (speed) speed.value = s.ttsSpeed;
  if (speedVal) speedVal.textContent = Number(s.ttsSpeed).toFixed(2) + '×';
  renderAiVoiceOptions(s.ttsProvider, s.voice);
  if (ttsState) ttsState.textContent = s.ttsOn ? '开' : '关';
  syncAiSettingsUI();
}
document.getElementById('aiMode').addEventListener('change', function(){
  /* 切到自带 key 且还没填任何语音 key：默认浏览器语音，免 key 先能用 */
  if (this.value === 'byok' &&
      !document.getElementById('aiOaKey').value.trim()) {
    document.getElementById('aiTtsProvider').value = 'browser';
    renderAiVoiceOptions('browser', 'system');
  }
  syncAiSettingsUI();
});
document.getElementById('aiProvider').addEventListener('change', syncAiSettingsUI);
document.getElementById('aiTtsProvider').addEventListener('change', function(){
  var provider = this.value;
  renderAiVoiceOptions(provider, aiVoiceDraft[provider]);
  syncAiSettingsUI();
});
document.getElementById('aiVoice').addEventListener('change', function(){
  var provider = document.getElementById('aiTtsProvider').value;
  aiVoiceDraft[provider] = this.value;
});
document.getElementById('aiSave').addEventListener('click', function(){
  if (!window.AI) return;
  var provider = document.getElementById('aiTtsProvider').value;
  aiVoiceDraft[provider] = document.getElementById('aiVoice').value;
  window.AI.saveSettings({
    mode: document.getElementById('aiMode').value,
    aiProvider: document.getElementById('aiProvider').value,
    dsKey: document.getElementById('aiDsKey').value,
    oaKey: document.getElementById('aiOaKey').value,
    customBase: document.getElementById('aiCustomBase').value,
    customKey: document.getElementById('aiCustomKey').value,
    customModel: document.getElementById('aiCustomModel').value,
    oaModel: document.getElementById('aiOaModel').value,
    model: document.getElementById('aiModel').value,
    code: document.getElementById('aiCode').value,
    ttsProvider: provider,
    voiceOa: aiVoiceDraft.openai,
    ttsSpeed: parseFloat(document.getElementById('aiSpeed').value)
  });
  toast('AI 设置已保存');
});
document.getElementById('btnAiTts').addEventListener('click', function(){
  if (!window.AI) return;
  var on = !window.AI.settings().ttsOn;
  window.AI.saveSettings({ ttsOn: on });
  fillAiSettings();
  toast(on ? '朗读用 AI 语音' : '朗读用浏览器语音');
});
document.getElementById('aiSpeed').addEventListener('input', function(){
  document.getElementById('aiSpeedVal').textContent = Number(this.value).toFixed(2) + '×';
});
document.getElementById('aiVoiceTrial').addEventListener('click', function(){
  var provider = document.getElementById('aiTtsProvider').value;
  var voice = document.getElementById('aiVoice').value;
  var code = document.getElementById('aiCode').value.trim();
  speak('The first follower is what transforms a lone nut into a leader.', 0.92, this,
        { provider: provider, voice: voice, code: code || undefined, force: true,
          mode: document.getElementById('aiMode').value,
          oaKey: document.getElementById('aiOaKey').value.trim() || undefined,
          speed: parseFloat(document.getElementById('aiSpeed').value) });
});
fillAiSettings();

/* 主题切换 */
(function () {
  var row = document.getElementById('themeRow');
  if (!row) return;
  row.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-theme-option]') : null;
    if (btn) applyTheme(btn.getAttribute('data-theme-option'), true);
  });
  applyTheme(themePref, false);
})();

/* 首页兔子：每次打开轮换一个动作，不与上次重复；
   切换主题时保留场景序号 */
(function(){
  var img = document.getElementById('heroImg');
  if (!img) return;
  var last = 0;
  try { last = Number(localStorage.getItem('bcz_bunny_last')); } catch (e) {}
  var count = 5;
  var scene = 1 + Math.floor(Math.random() * count);
  if (scene === last) scene = scene % count + 1;
  var cache = {};
  var token = 0;
  var loading = false;

  function loadHero(theme, next) {
    var moon = theme === 'moonroom';
    var key = (moon ? 'moon-art-' : 'bunny-art-') + next;
    var my = ++token;
    loading = true;

    function show(src) {
      if (my !== token) return;
      loading = false;
      if (!src) {
        if (!img.hasAttribute('src')) img.src = './art/hero.jpg';
        toast('插画加载失败，请稍后再试');
        return;
      }
      // 加载成功才切换，慢网或失败时保留上一张。
      scene = next;
      img.dataset.scene = scene;
      img.src = src;
      try { localStorage.setItem('bcz_bunny_last', String(scene)); } catch (e) {}
    }

    if (theme === 'raingarden') {
      var rain = new Image();
      rain.onload = function () { show(rain.src); };
      rain.onerror = function () { show(null); };
      rain.src = './art/rain/hero-0' + next + '.webp';
      return;
    }
    if (cache[key]) { show(cache[key]); return; }
    var sc = document.createElement('script');
    sc.src = './' + key + '.js';
    sc.onerror = function () { sc.remove(); show(null); };
    sc.onload = function () {
      sc.remove();
      cache[key] = moon ? window.MOON_ART_ONE : window.BUNNY_ART_ONE;
      show(cache[key]);
    };
    document.head.appendChild(sc);
  }

  // 仅接管从今日页顶部开始的单指下拉，其他方向交给浏览器。
  var home = document.getElementById('tab-today');
  var app = document.getElementById('app');
  var threshold = 110;
  var start = null;
  var distance = 0;

  function resetPull() {
    start = null;
    distance = 0;
    home.classList.remove('pulling', 'pull-ready');
    home.style.removeProperty('--pull');
    home.style.removeProperty('--pullp');
  }
  function atTop() {
    return home.classList.contains('active') && window.scrollY <= 0 &&
      document.body.style.overflow !== 'hidden';
  }

  app.addEventListener('touchstart', function (e) {
    if (start) resetPull();
    if (e.touches.length !== 1 || !atTop() || loading) return;
    if (!e.target.closest('#tab-today, .top')) return;
    start = e.touches[0];
  }, { passive: true });

  app.addEventListener('touchmove', function (e) {
    if (!start) return;
    if (e.touches.length !== 1 || !atTop() || !e.cancelable) return resetPull();
    var touch = e.touches[0];
    var dy = touch.clientY - start.clientY;
    var dx = Math.abs(touch.clientX - start.clientX);
    if (dy <= 0 || dx >= dy) return resetPull();
    e.preventDefault();
    distance = dy;
    home.classList.add('pulling');
    home.classList.toggle('pull-ready', dy >= threshold);
    // 缝先迅速撑开（40px 内到位），保证圆环不被上下裁掉；
    // 之后转为轻阻尼，继续拖动时最多展开 120px。
    var offset = Math.min(44, dy * 1.7);
    if (dy > 27) offset += (Math.min(dy, threshold) - 27) * 0.22;
    if (dy > threshold) offset += (dy - threshold) * 0.18;
    home.style.setProperty('--pull', Math.min(120, offset) + 'px');
    // 圆环按进度画圈：0 → 空圈，100 → 画满一整圈。
    // 用 0.7 次幂让前段涨得快，拉一半就已经过了三分之二。
    home.style.setProperty('--pullp', Math.round(Math.pow(Math.min(1, dy / threshold), 0.7) * 100));
  }, { passive: false });

  app.addEventListener('touchend', function (e) {
    if (!start) return;
    var refresh = !e.touches.length && distance >= threshold && atTop() && !loading;
    resetPull();
    if (refresh) loadHero(themeEffective, scene % count + 1);
  }, { passive: true });
  app.addEventListener('touchcancel', resetPull, { passive: true });
  /* MOONROOM 装饰件（月相/分隔线）：进月光书房才懒加载 moon-decor.js */
  var ornLoaded = false;
  function loadOrn() {
    if (ornLoaded || !document.querySelector('img[data-orn]')) return;
    var fill = function () {
      ornLoaded = true;
      var imgs = document.querySelectorAll('img[data-orn]');
      for (var i = 0; i < imgs.length; i++) {
        var src = window.MOON_ORN && window.MOON_ORN[imgs[i].getAttribute('data-orn')];
        if (src) imgs[i].src = src;
      }
    };
    if (window.MOON_ORN) { fill(); return; }
    var sc = document.createElement('script');
    sc.src = './moon-decor.js';
    sc.onload = fill;
    document.head.appendChild(sc);
  }
  var artTheme;
  function syncArt(effective) {
    // 跨主题时先清掉旧图，避免加载期间用新主题的混合模式显示旧底色。
    if (artTheme && artTheme !== effective) {
      document.querySelectorAll("#heroImg, img[data-decor]").forEach(function (el) {
        el.removeAttribute("src");
      });
    }
    artTheme = effective;
    loadHero(effective, scene);
    if (effective === 'moonroom') loadOrn();
    if (window.DECOR_LAZY && window.DECOR_LAZY.refresh) window.DECOR_LAZY.refresh();
  }
  window.__onThemeChange = syncArt;
  syncArt(themeEffective);
})();

/* ---------- 自定义词条对外 ---------- */
window.VOCAB = {
  addItems: function(items, sourceTitle){
    var added = mergeCustomItems(items, sourceTitle, false);
    if (added) { save(); renderAllTabs(); }
    return added;
  },
  dumpCustom: function(){ return customItems; },
  removeByTerm: function(term){
    var key = String(term || '').trim().toLowerCase();
    if (!key) return false;
    var hit = customItems.filter(function(it){ return it.term.trim().toLowerCase() === key; })[0];
    return hit ? deleteCustomItem(hit.id, false) : false;
  }
};

/* 启动 */
var appVersion = document.getElementById('appVersion');
if (appVersion) appVersion.textContent = 'Recite · v115';
renderFilters();
renderGrammar();
renderAllTabs();
applyHash();
window.addEventListener('hashchange', applyHash);
if ('serviceWorker' in navigator) {
  var swReg = null, swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', function(){
    if (swReloaded) return;
    swReloaded = true;
    location.reload();
  });
  window.addEventListener('load', function(){
    navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'})
      .then(function(r){ swReg = r; r.update().catch(function(){}); })
      .catch(function(){});
  });
  document.addEventListener('visibilitychange', function(){
    if (!document.hidden && swReg) swReg.update().catch(function(){});
  });
}
/* 弹层通用关闭：点空白 / 下拉关闭（iOS 习惯） */
(function(){
  function closeSheet(box){
    var cancel = box.querySelector('#impCancel,#vocabCancel,#askClose');
    if (cancel) cancel.click(); else box.classList.remove('open');
  }
  function wire(box){
    if (!box || box.dataset.swipeWired) return;
    box.dataset.swipeWired = '1';
    box.addEventListener('click', function(e){ if (e.target === box) closeSheet(box); });
    var sheet = box.querySelector('.sheet');
    if (!sheet) return;
    var startY = null, dy = 0;
    sheet.addEventListener('touchstart', function(e){
      if (sheet.scrollTop > 0) { startY = null; return; }
      startY = e.touches[0].clientY; dy = 0;
    }, {passive:true});
    sheet.addEventListener('touchmove', function(e){
      if (startY == null) return;
      dy = e.touches[0].clientY - startY;
      if (dy > 0) sheet.style.transform = 'translateY(' + dy + 'px)';
    }, {passive:true});
    sheet.addEventListener('touchend', function(){
      if (startY == null) return;
      sheet.style.transform = '';
      if (dy > 90) closeSheet(box);
      startY = null; dy = 0;
    });
  }
  ['importSheet','vocabSheet','askSheet'].forEach(function(id){ wire(document.getElementById(id)); });
  new MutationObserver(function(){
    ['importSheet','vocabSheet','askSheet'].forEach(function(id){ wire(document.getElementById(id)); });
  }).observe(document.body, {childList:true});
})();
/* iOS 边缘右滑返回：覆盖层打开时 pushState，popstate 关闭最上层 */
(function(){
  var LAYERS = {
    session: 'sClose', articleView: 'avBack', artSes: 'asClose',
    importSheet: 'impCancel', vocabSheet: 'vocabCancel', askSheet: 'askClose'
  };
  var stack = [], fromPop = false, expectPop = 0;
  function isOpen(el){ return el && el.classList.contains('open'); }
  function watch(id){
    var el = document.getElementById(id);
    if (!el || el.dataset.navWired) return;
    el.dataset.navWired = '1';
    new MutationObserver(function(){
      if (isOpen(el) && stack.indexOf(id) < 0) {
        stack.push(id);
        history.pushState({layer:id}, '');
      } else if (!isOpen(el) && stack.indexOf(id) >= 0) {
        var wasTop = stack[stack.length - 1] === id;
        stack.splice(stack.indexOf(id), 1);
        /* 手动关闭栈顶：back 掉它自己的历史条目，并抑制随之而来的
           popstate，否则 popstate 会再把下一层也关掉 */
        if (!fromPop && wasTop) { expectPop++; history.back(); }
      }
    }).observe(el, {attributes:true, attributeFilter:['class']});
  }
  Object.keys(LAYERS).forEach(watch);
  new MutationObserver(function(){ Object.keys(LAYERS).forEach(watch); })
    .observe(document.body, {childList:true});
  window.addEventListener('popstate', function(){
    if (expectPop > 0) { expectPop--; return; }
    var id = stack[stack.length - 1];
    if (!id) return;
    var el = document.getElementById(id);
    if (!isOpen(el)) { stack.pop(); return; }
    fromPop = true;
    var btn = document.getElementById(LAYERS[id]);
    if (btn) btn.click(); else el.classList.remove('open');
    setTimeout(function(){ fromPop = false; }, 50);
  });
})();
/* 背诵界面常亮：Wake Lock，退出释放，切回前台重新申请，不支持则忽略 */
(function(){
  var lock = null, want = false;
  function anyOpen(){
    return ['session','artSes'].some(function(id){
      var el = document.getElementById(id);
      return el && el.classList.contains('open');
    });
  }
  function acquire(){
    if (!want || lock || !('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').then(function(l){
      lock = l;
      l.addEventListener('release', function(){ if (lock === l) lock = null; });
      if (!want) release();
    }).catch(function(){});
  }
  function release(){
    if (lock) { var l = lock; lock = null; l.release().catch(function(){}); }
  }
  function sync(){ want = anyOpen(); if (want) acquire(); else release(); }
  ['session','artSes'].forEach(function(id){
    var el = document.getElementById(id);
    if (el) new MutationObserver(sync).observe(el, {attributes:true, attributeFilter:['class']});
  });
  document.addEventListener('visibilitychange', function(){
    if (document.visibilityState === 'visible') { lock = null; sync(); }
  });
})();
/* 去掉长按系统菜单，保留划词选中 */
document.addEventListener('contextmenu',function(e){if(!/INPUT|TEXTAREA/.test(e.target.tagName))e.preventDefault();});
