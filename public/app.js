/* ============ 数据与状态 ============ */
var DATA = window.BCZ_DATA;
var GRAM = DATA.grammar;

/* ---------- AI 提取的自定义词条 ---------- */
var CUSTOM_KEY = 'bcz_custom_items_v1';
var VOCAB_TYPES = ['单词', '词组', '习语', '搭配'];
function sanitizeItem(it, sourceTitle){
  it = it || {};
  var term = String(it.term || '').trim();
  if (!term) return null;
  return {
    id: typeof it.id === 'string' && it.id ? it.id : null,
    term: term,
    type: VOCAB_TYPES.indexOf(it.type) >= 0 ? it.type : '单词',
    ipa: String(it.ipa || '').trim() || '—',
    cn: String(it.cn || ''),
    en: String(it.en || ''),
    ex: String(it.ex || ''),
    cloze: String(it.cloze || it.ex || ''),
    tc: String(it.tc || sourceTitle || 'AI 提取'),
    tags: Array.isArray(it.tags) && it.tags.length ? it.tags.map(String) : ['AI 提取'],
    accept: Array.isArray(it.accept) && it.accept.length ? it.accept.map(String) : [term],
    note: String(it.note || '')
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
    var it = sanitizeItem(raw, sourceTitle);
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

var KEY = 'bcz_progress_v1';
var INTERVAL = { '生': 1, '半熟': 3, '熟': 7 };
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
  return { v: 1, items: items, log: {}, streak: { last: null, days: 0 }, showIpa: true };
}
function load(){
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var o = JSON.parse(raw);
      if (o && o.items) {
        ITEMS.forEach(function(it){
          if (!o.items[it.id]) o.items[it.id] = { st: '生', due: today(), reps: 0, last: null };
        });
        if (!o.log) o.log = {};
        if (!o.streak) o.streak = { last: null, days: 0 };
        if (typeof o.showIpa !== 'boolean') o.showIpa = true;
        return o;
      }
    }
  } catch (e) {}
  return fresh();
}
var S = load();
function save(){
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('本地存储不可用，进度可能无法保存'); }
}

/* ---------- 复习队列 ---------- */
function dueIds(){
  var t = today();
  return ITEMS.filter(function(it){ return S.items[it.id].due <= t; })
    .sort(function(a, b){
      var da = S.items[a.id].due, db = S.items[b.id].due;
      if (da !== db) return da < db ? -1 : 1;
      return a.idx - b.idx;
    })
    .map(function(it){ return it.id; });
}
function counts(){
  var c = { '生': 0, '半熟': 0, '熟': 0 };
  ITEMS.forEach(function(it){ c[S.items[it.id].st]++; });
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
  r.due = addDays(today(), INTERVAL[st]);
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
  el._t = setTimeout(function(){ el.classList.remove('show'); }, 1900);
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
var CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>';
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
  document.getElementById('todayCount').textContent = due.length;
  document.getElementById('heroLabel').textContent = due.length
    ? (function(){
        var extra = due.filter(function(id){ return S.items[id].due < today(); }).length;
        return extra > 0 ? '今日待复习 · 含 ' + extra + ' 条逾期' : '今日待复习';
      })()
    : '今天没有到期词条，可以加练一轮';
  document.getElementById('sNew').textContent = c['生'];
  document.getElementById('sHalf').textContent = c['半熟'];
  document.getElementById('sOk').textContent = c['熟'];
  document.getElementById('streakNum').textContent = S.streak.days;

  var box = document.getElementById('queueList');
  if (!due.length) {
    box.innerHTML = '<div class="queue-item"><span class="qt" style="color:var(--muted)">已全部复习完毕</span></div>';
  } else {
    box.innerHTML = due.slice(0, 6).map(function(id){
      var it = MAP[id], r = S.items[id];
      return '<div class="queue-item" data-open="' + id + '">' +
        '<span class="dot ' + ST_CLASS[r.st] + '"></span>' +
        '<span class="qt">' + esc(it.term) + '</span>' +
        '<span class="tag">' + esc(it.type) + '</span></div>';
    }).join('');
    box.querySelectorAll('[data-open]').forEach(function(el){
      el.addEventListener('click', function(){ startSession('card', [el.getAttribute('data-open')]); });
    });
  }
  document.getElementById('queueHint').textContent = due.length ? '共 ' + due.length + ' 条' : '';
  var done = S.log[today()] || 0;
  document.getElementById('todayFoot').innerHTML = done
    ? '今天已经背了 <b style="color:var(--primary)">' + done + '</b> 条'
    : '生词 1 天后复习 · 半熟 3 天 · 熟 7 天';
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
  var list = ITEMS.filter(matches);
  var box = document.getElementById('allList');
  if (!list.length) {
    box.innerHTML = '<div class="queue-item"><span class="qt" style="color:var(--muted)">没有匹配的词条</span></div>';
  } else {
    box.innerHTML = list.map(function(it){
      var r = S.items[it.id];
      return '<div class="list-item" data-id="' + it.id + '">' +
        '<div class="list-head">' +
          '<span class="dot ' + ST_CLASS[r.st] + '" style="margin-top:1px"></span>' +
          '<span class="term" style="flex:1">' + esc(it.term) + ' <span class="ipa" style="font-weight:400;font-size:14px;color:var(--muted)">' + esc(it.ipa) + '</span>' +
            '<span class="cn">' + esc(it.cn) + '</span></span>' + speakBtn(it.term) +
        '</div>' +
        '<div class="list-body">' +
          '<p><span class="k">英文</span>' + esc(it.en) + '</p>' +
          '<p><span class="k">例句</span>' + highlight(it.ex, it.term) + '</p>' +
          '<p><span class="k">备注</span>' + esc(it.note) + '</p>' +
          '<p><span class="k">状态</span>' + r.st + ' · 下次 ' + r.due + ' · 已复习 ' + r.reps + ' 次</p>' +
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
  document.getElementById('allFoot').textContent = '共 ' + ITEMS.length + ' 条 · 当前显示 ' + list.length + ' 条';
}
function renderGrammar(){
  var g = GRAM;
  var html = '<div class="card g-card">' +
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
}
function renderMe(){
  var c = counts();
  var total = ITEMS.length;
  var bar = document.getElementById('distBar');
  bar.innerHTML = '<i style="width:' + (c['生'] / total * 100) + '%;background:var(--red)"></i>' +
    '<i style="width:' + (c['半熟'] / total * 100) + '%;background:var(--amber)"></i>' +
    '<i style="width:' + (c['熟'] / total * 100) + '%;background:var(--primary)"></i>';
  document.getElementById('distLegend').innerHTML =
    '<span><b style="background:var(--red)"></b>生 ' + c['生'] + '</span>' +
    '<span><b style="background:var(--amber)"></b>半熟 ' + c['半熟'] + '</span>' +
    '<span><b style="background:var(--primary)"></b>熟 ' + c['熟'] + '</span>';
  var reps = 0;
  ITEMS.forEach(function(it){ reps += S.items[it.id].reps; });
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
function startSession(mode, ids){
  var queue = ids ? ids.slice() : dueIds();
  var extra = false;
  if (!queue.length) {
    queue = shuffle(ITEMS.map(function(it){ return it.id; }));
    extra = true;
  }
  if (mode === 'spell') queue = shuffle(queue);
  ses = { mode: mode, queue: queue, idx: 0, extra: extra, revealed: false,
          stat: { '生': 0, '半熟': 0, '熟': 0 }, right: 0, wrong: 0 };
  sessionEl.classList.add('open');
  document.body.style.overflow = 'hidden';
  renderSes();
}
function closeSes(){
  sessionEl.classList.remove('open');
  document.body.style.overflow = '';
  ses = null;
  renderAllTabs();
}
document.getElementById('sClose').addEventListener('click', closeSes);
function sesHeader(){
  var n = ses.queue.length;
  var p = n ? (ses.idx / n * 100) : 0;
  document.getElementById('sProgress').style.width = p + '%';
  document.getElementById('sCount').textContent = Math.min(ses.idx + 1, n) + '/' + n;
}
function renderSes(){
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
function cardFace(it){
  var long = it.term.length > 16 ? ' long' : '';
  return '<div class="face card fill">' +
    '<div class="kind">' + esc(it.type) + ' · ' + esc(it.tc) + '</div>' +
    '<div class="word' + long + '">' + esc(it.term) + speakBtn(it.term) + '</div>' +
    ipaLine(it) +
    '<div class="hint" id="hintBox">' + clozeHtml(it) + '</div>' +
    '<div id="answerBox"></div>' +
    '</div>';
}
function cardFoot(){
  return '<button class="btn btn-primary reveal-btn" id="btnReveal">看答案</button>' +
    '<div class="grade" id="gradeBox">' +
      '<button class="g1" data-st="生"><b>生</b><small>明天</small></button>' +
      '<button class="g2" data-st="半熟"><b>半熟</b><small>3 天后</small></button>' +
      '<button class="g3" data-st="熟"><b>熟</b><small>7 天后</small></button>' +
    '</div>';
}
function answerHtml(it){
  return '<div class="answer">' +
    '<div class="cn">' + esc(it.cn) + '</div>' +
    '<div class="en">' + esc(it.en) + '</div>' +
    '<div class="ex">' + highlight(it.ex, it.term) + speakBtn(it.ex) + '</div>' +
    '<div class="note">' + esc(it.note) + '</div>' +
    '<div class="meta"><span>标签：' + esc(it.tags.join(' / ')) + '</span><span>原片 ' + esc(it.tc) + '</span><span>已复习 ' + S.items[it.id].reps + ' 次</span></div>' +
    '</div>';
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
  document.querySelectorAll('[data-say]').forEach(function(b){
    b.addEventListener('click', function(e){
      e.stopPropagation();
      speak(b.getAttribute('data-say'), undefined, b);
    });
  });
  if (ses.mode === 'card') {
    document.getElementById('btnReveal').addEventListener('click', function(){
      ses.revealed = true;
      document.getElementById('hintBox').style.display = 'none';
      document.getElementById('answerBox').innerHTML = answerHtml(it);
      document.querySelectorAll('#answerBox [data-say]').forEach(function(b){
        b.addEventListener('click', function(e){
          e.stopPropagation();
          speak(b.getAttribute('data-say'), undefined, b);
        });
      });
      document.getElementById('btnReveal').style.display = 'none';
      document.getElementById('gradeBox').classList.add('show');
    });
    document.querySelectorAll('#gradeBox [data-st]').forEach(function(b){
      b.addEventListener('click', function(){
        var st = b.getAttribute('data-st');
        grade(it.id, st);
        ses.stat[st]++;
        ses.idx++;
        renderSes();
      });
    });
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
  var total = ses.queue.length;
  var body;
  if (ses.mode === 'spell') {
    body = '<div class="done">' +
      '<div class="badge-ok">' + CHECK_SVG + '</div>' +
      ((window.DECOR&&window.DECOR.teacup)?'<img class="done-art" src="'+window.DECOR.teacup+'" alt="">':'') + '<h2>本轮拼写完成</h2>' +
      '<p>' + (ses.extra ? '今天没有到期词条，这是加练的一轮' : '共练了 ' + total + ' 条') + '</p>' +
      '<div class="nums">' +
        '<div><b style="color:var(--primary)">' + ses.right + '</b><span>正确</span></div>' +
        '<div><b style="color:var(--red)">' + ses.wrong + '</b><span>错误</span></div>' +
        '<div><b>' + Math.round(ses.right / Math.max(1, ses.right + ses.wrong) * 100) + '%</b><span>正确率</span></div>' +
      '</div>' +
      '<div class="acts"><button class="btn btn-ghost" id="btnDoneBack" style="flex:1">返回首页</button>' +
        '<button class="btn btn-primary" id="btnDoneAgain" style="flex:1">再练一轮</button></div>' +
      '</div>';
  } else {
    body = '<div class="done">' +
      '<div class="badge-ok">' + CHECK_SVG + '</div>' +
      ((window.DECOR&&window.DECOR.candle)?'<img class="done-art" src="'+window.DECOR.candle+'" alt="">':'') + '<h2>本轮完成</h2>' +
      '<p>' + (ses.extra ? '今天没有到期词条，这是加练的一轮' : '共背了 ' + total + ' 条，已排好下次复习') + '</p>' +
      '<div class="nums">' +
        '<div><b style="color:var(--red)">' + st['生'] + '</b><span>生 · 明天</span></div>' +
        '<div><b style="color:var(--amber)">' + st['半熟'] + '</b><span>半熟 · 3 天</span></div>' +
        '<div><b style="color:var(--primary)">' + st['熟'] + '</b><span>熟 · 7 天</span></div>' +
      '</div>' +
      '<div class="acts"><button class="btn btn-ghost" id="btnDoneBack" style="flex:1">返回首页</button>' +
        '<button class="btn btn-primary" id="btnDoneAgain" style="flex:1">再来一轮</button></div>' +
      '</div>';
  }
  document.getElementById('sBody').innerHTML = body;
  document.getElementById('sFoot').innerHTML = '<div style="text-align:center;font-size:13px;color:var(--muted)">已连续打卡 ' + S.streak.days + ' 天</div>';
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
      if (!d.items) throw new Error('bad');
      if (Array.isArray(o.custom)) mergeCustomItems(o.custom, null, true);
      S = d;
      ITEMS.forEach(function(it){
        if (!S.items[it.id]) S.items[it.id] = { st: '生', due: today(), reps: 0, last: null };
      });
      if (!S.log) S.log = {};
      if (!S.streak) S.streak = { last: null, days: 0 };
      save();
      renderAllTabs();
      if (Array.isArray(o.notes) && window.NOTES) window.NOTES.merge(o.notes);
      if (o.arts && window.ART && o.arts.length) window.ART.load(o.arts);
      toast('进度已导入');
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
  siliconflow: [
    ['claire', 'Claire（女声 · 默认）'], ['anna', 'Anna（女声）'],
    ['bella', 'Bella（女声）'], ['diana', 'Diana（女声）'],
    ['alex', 'Alex（男声）'], ['benjamin', 'Benjamin（男声）'],
    ['charles', 'Charles（男声）'], ['david', 'David（男声）']
  ],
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
/* 两个服务各记一个未保存的音色选择，来回切换不丢 */
var aiVoiceDraft = { browser: 'system', siliconflow: 'claire', openai: 'nova' };
function renderAiVoiceOptions(provider, selected){
  var voice = document.getElementById('aiVoice');
  if (!voice) return;
  var list = AI_VOICES[provider] || AI_VOICES.siliconflow;
  voice.innerHTML = list.map(function(v){
    return '<option value="' + v[0] + '">' + v[1] + '</option>';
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
  show('aiModelRow', !byok || aiProvider === 'siliconflow');
  show('aiOaModelRow', byok && aiProvider === 'openai');
  show('aiCustomBaseRow', byok && aiProvider === 'custom');
  show('aiCustomModelRow', byok && aiProvider === 'custom');
  show('aiCustomKeyRow', byok && aiProvider === 'custom');
  show('aiSfKeyRow', byok && (aiProvider === 'siliconflow' || ttsProvider === 'siliconflow'));
  show('aiOaKeyRow', byok && (aiProvider === 'openai' || ttsProvider === 'openai'));
  show('aiCodeRow', !byok);
  var hint = document.getElementById('aiHint');
  if (hint) hint.textContent = byok
    ? '自带 key 模式：key 只存在这台设备的浏览器里，AI 和语音都直连官方接口，不经过本站服务器，用你自己的余额。'
    : 'AI 讲解、生词提取、智能清洗走硅基流动；语音可选 OpenAI。访问码只存在这台设备上。';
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
  document.getElementById('aiSfKey').value = s.sfKey;
  document.getElementById('aiOaKey').value = s.oaKey;
  document.getElementById('aiCustomBase').value = s.customBase;
  document.getElementById('aiCustomKey').value = s.customKey;
  document.getElementById('aiCustomModel').value = s.customModel;
  var oaModel = document.getElementById('aiOaModel');
  oaModel.value = s.oaModel;
  if (oaModel.value !== s.oaModel) oaModel.value = 'gpt-4o-mini';
  if (sel) sel.value = s.model;
  if (code) code.value = s.code;
  aiVoiceDraft.siliconflow = s.voiceSf;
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
      !document.getElementById('aiSfKey').value.trim() &&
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
    sfKey: document.getElementById('aiSfKey').value,
    oaKey: document.getElementById('aiOaKey').value,
    customBase: document.getElementById('aiCustomBase').value,
    customKey: document.getElementById('aiCustomKey').value,
    customModel: document.getElementById('aiCustomModel').value,
    oaModel: document.getElementById('aiOaModel').value,
    model: document.getElementById('aiModel').value,
    code: document.getElementById('aiCode').value,
    ttsProvider: provider,
    voiceSf: aiVoiceDraft.siliconflow,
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
          sfKey: document.getElementById('aiSfKey').value.trim() || undefined,
          oaKey: document.getElementById('aiOaKey').value.trim() || undefined,
          speed: parseFloat(document.getElementById('aiSpeed').value) });
});
fillAiSettings();

/* 首页兔子：每次打开轮换一个动作，不与上次重复 */
(function(){
  var img = document.getElementById('heroImg');
  if (!img) return;
  var last = 0;
  try { last = parseInt(localStorage.getItem('bcz_bunny_last') || '0', 10) || 0; } catch (e) {}
  var n = 1 + Math.floor(Math.random() * 5);
  if (n === last) n = n % 5 + 1;
  if (window.BUNNY_ART && window.BUNNY_ART[n - 1]) img.src = window.BUNNY_ART[n - 1];
  try { localStorage.setItem('bcz_bunny_last', String(n)); } catch (e) {}
})();

/* 窗台盆栽：按天轮换两盆 */
(function(){
  if (!window.DECOR) return;
  var plants = ['succulent','fern','daisy','forgetmenot','ivy','lemon'];
  var day = Math.floor(Date.now() / 86400000);
  var a = document.getElementById('sillA'), b = document.getElementById('sillB');
  if (a) a.src = window.DECOR[plants[day % 6]];
  if (b) b.src = window.DECOR[plants[(day + 3) % 6]];
})();

/* ---------- 自定义词条对外 ---------- */
window.VOCAB = {
  addItems: function(items, sourceTitle){
    var added = mergeCustomItems(items, sourceTitle, false);
    if (added) { save(); renderAllTabs(); }
    return added;
  },
  dumpCustom: function(){ return customItems; }
};

/* 启动 */
renderFilters();
renderGrammar();
renderAllTabs();
applyHash();
window.addEventListener('hashchange', applyHash);
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function(){
    navigator.serviceWorker.register('./sw.js').catch(function(){});
  });
}
