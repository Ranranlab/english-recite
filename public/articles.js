/* ============================================================
   文章模块：导入 PDF / TXT / 粘贴文本 → 抠正文 → 清洗 → 分句 → 逐句背诵
   ============================================================ */
(function () {
  'use strict';

  var AKEY = 'bcz_articles_v1';
  var MAX_CHARS = 260000;
  var MAX_SENTS = 1500;
  var BATCH = 25;                 // 一轮最多背多少句
  var IST = { '生': 1, '半熟': 3 };
  var OK_SEQ = [7, 14, 30, 60, 90];   // 连续「熟」间隔递增，封顶 90 天
  /* prevStreak: 之前连续答「熟」次数（旧数据无此字段按 0） */
  function intervalFor(prevStreak, st) {
    if (st === '熟') {
      var streak = (prevStreak || 0) + 1;
      return { days: OK_SEQ[Math.min(streak - 1, OK_SEQ.length - 1)], streak: streak };
    }
    return { days: IST[st] || 1, streak: 0 };   // 生/半熟清零熟计数
  }

  var store = { arts: [] };  // 真正加载在清洗函数定义之后，见下方
  var cur = null;                 // 当前打开的文章
  var ses = null;                 // 逐句会话
  var pending = null;             // 待导入的解析结果
  var editingId = null;           // 正在编辑的已导入文章 id
  var armedDel = false;

  if (window.pdfjsLib) {
    try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js'; } catch (e) {}
  }

  /* ---------------- 存储 ---------------- */
  /* 导入/存储数据清洗：备份文件按不可信处理 */
  var ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  function validId(id) { return typeof id === 'string' && ID_RE.test(id); }
  function limitStr(v, max) { return String(v == null ? '' : v).slice(0, max); }
  function clampCount(v) {
    var n = Math.floor(Number(v));
    if (!isFinite(n) || n < 0) return 0;
    return Math.min(n, 10000);
  }
  function validDateStr(v) {
    if (typeof v !== 'string') return false;
    var m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }
  function validIso(v) {
    return typeof v === 'string' && validDateStr(v.slice(0, 10)) &&
      (v.length === 10 || v.charAt(10) === 'T');
  }
  /* 返回清洗后的文章或 null（id 不合规/无正文则丢弃） */
  function sanitizeArticle(a) {
    if (!a || typeof a !== 'object' || !validId(a.id)) return null;
    var paras = [];
    var total = 0;
    (Array.isArray(a.paras) ? a.paras : []).slice(0, 500).forEach(function (sents) {
      if (!Array.isArray(sents)) return;
      var clean = [];
      sents.forEach(function (t) {
        if (total >= MAX_SENTS) return;
        var str = limitStr(t, 2000);
        if (str.trim()) { clean.push(str); total++; }
      });
      if (clean.length) paras.push(clean);
    });
    if (!paras.length) return null;
    var prog = {};
    var srcProg = (a.prog && typeof a.prog === 'object') ? a.prog : {};
    Object.keys(srcProg).forEach(function (k) {
      var m = k.match(/^(\d{1,4})-(\d{1,4})$/);
      if (!m) return;
      var pi = +m[1], si = +m[2];
      if (!paras[pi] || si >= paras[pi].length) return;
      var r = srcProg[k] || {};
      prog[k] = {
        st: ['生', '半熟', '熟'].indexOf(r.st) >= 0 ? r.st : '生',
        due: validDateStr(r.due) ? r.due : '',
        reps: clampCount(r.reps),
        streak: clampCount(r.streak)
      };
    });
    var done = {};
    var srcDone = (a.done && typeof a.done === 'object') ? a.done : {};
    Object.keys(srcDone).forEach(function (k) {
      if (/^\d{1,4}-\d{1,4}$/.test(k) && srcDone[k]) done[k] = true;
    });
    return {
      id: a.id,
      title: limitStr(a.title || '未命名文章', 200),
      src: limitStr(a.src, 200),
      cAt: validIso(a.cAt) ? a.cAt : new Date().toISOString(),
      lastAt: validIso(a.lastAt) ? a.lastAt : undefined,
      paras: paras,
      prog: prog,
      done: done,
      pos: (a.pos && (a.pos.mode === 'read' || a.pos.mode === 'list' || a.pos.mode === 'chain') && isFinite(a.pos.scroll))
        ? { mode: a.pos.mode, scroll: Math.max(0, Math.min(1e6, +a.pos.scroll)) } : undefined,
      kind: a.kind === 'song' ? 'song' : undefined,
      liaison: sanitizeLiaison(a.liaison, paras),
      stuckParas: sanitizeStuck(a.stuckParas, paras)
    };
  }
  function sanitizeLiaison(src, paras) {
    if (!src || typeof src !== 'object') return undefined;
    var out = {}, n = 0;
    Object.keys(src).forEach(function (k) {
      var m = k.match(/^(\d{1,4})-(\d{1,4})$/);
      if (!m || n >= MAX_SENTS) return;
      var pi = +m[1], si = +m[2];
      if (!paras[pi] || si >= paras[pi].length) return;
      var raw = src[k];
      if (typeof raw === 'string') {
        var v = limitStr(raw, 200).trim();
        if (v) { out[k] = v; n++; }
      } else if (raw && Array.isArray(raw.tokens)) {
        var toks = raw.tokens.slice(0, 60).map(function (t) {
          if (!t || typeof t !== 'object') return null;
          var w = limitStr(t.w, 40).trim();
          if (!w) return null;
          return { w: w, ipa: limitStr(t.ipa, 40).trim(),
            link: !!t.link, stress: !!t.stress, weak: !!t.weak };
        }).filter(Boolean);
        if (toks.length) { out[k] = { tokens: toks }; n++; }
      }
    });
    return n ? out : undefined;
  }
  function sanitizeStuck(src, paras) {
    if (!Array.isArray(src)) return undefined;
    var out = [], seen = {};
    src.forEach(function (v) {
      var n = Math.floor(+v);
      if (isFinite(n) && n >= 0 && n < paras.length && !seen[n]) { seen[n] = true; out.push(n); }
    });
    return out.length ? out.sort(function (x, y) { return x - y; }) : undefined;
  }
  function sanitizeArts(list) {
    var arts = [], dropped = 0, seen = {};
    (Array.isArray(list) ? list : []).slice(0, 200).forEach(function (raw) {
      var a = sanitizeArticle(raw);
      if (!a || seen[a.id]) { dropped++; return; }
      seen[a.id] = true;
      arts.push(a);
    });
    return { arts: arts, dropped: dropped };
  }
  function loadStore() {
    try {
      var raw = localStorage.getItem(AKEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && Array.isArray(o.arts)) return { arts: sanitizeArts(o.arts).arts };
      }
    } catch (e) {}
    return { arts: [] };
  }
  function saveStore() {
    try { localStorage.setItem(AKEY, JSON.stringify(store)); }
    catch (e) { toast('文章太大存不下，删掉几篇不用的再试'); }
  }
  store = loadStore();
  /* 修复旧版误拆：句尾是缩略词（如 Mt.）的与下一句合并，prog 键重映射 */
  (function repairSplits() {
    var ABBR_END = /(?:^|[\s"'\u201c\u201d\u2018\u2019(\[])(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|Ft|vs|etc|Fig|No|Inc|Ltd|Co|Gen|Sen|Rep|Gov|Capt|Lt|Col|Sgt|Rev|Hon|Pres)\.$/i;
    var changed = false;
    store.arts.forEach(function (a) {
      var newParas = [], keyMap = {};
      a.paras.forEach(function (sents, pi) {
        var out = [];
        sents.forEach(function (t, si) {
          if (out.length && ABBR_END.test(out[out.length - 1])) {
            out[out.length - 1] = out[out.length - 1] + ' ' + t;
            keyMap[pi + '-' + si] = pi + '-' + (out.length - 1);
            changed = true;
          } else {
            keyMap[pi + '-' + si] = pi + '-' + out.length;
            out.push(t);
          }
        });
        newParas.push(out);
      });
      if (changed) {
        a.paras = newParas;
        var prog = {};
        Object.keys(a.prog || {}).forEach(function (k) {
          var nk = keyMap[k];
          if (nk && !prog[nk]) prog[nk] = a.prog[k];
        });
        a.prog = prog;
      }
    });
    if (changed) saveStore();
  })();
  function newId() { return 'a' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100); }

  /* ---------------- 文本清洗 ---------------- */
  function isNoise(line) {
    var t = line.trim();
    if (!t) return true;
    if (/^[\d\s.\-–—|/]+$/.test(t)) return true;                      // 页码 / 分隔线
    if (/^(page|p\.)\s*\d+(\s*(of|\/)\s*\d+)?$/i.test(t)) return true;
    if (/^(chapter|part|unit|section)\s+[\divxlc]+$/i.test(t)) return false;
    if (/©|copyright|all rights reserved|www\.|https?:\/\//i.test(t) && t.length < 90) return true;
    if (/^[\W_]+$/.test(t)) return true;                               // 纯符号
    return false;
  }

  function median(nums) {
    if (!nums.length) return 0;
    var a = nums.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  // pages: [ [line, line...], ... ]  →  [ '段落文本', ... ]
  function pdfPagesToParas(pages) {
    var drop = {};
    if (pages.length >= 3) {
      var cnt = {};
      pages.forEach(function (ls) {
        var seen = {};
        ls.forEach(function (l) {
          var k = l.trim();
          if (!k || k.length > 90 || seen[k]) return;
          seen[k] = 1;
          cnt[k] = (cnt[k] || 0) + 1;
        });
      });
      var thr = Math.max(2, Math.ceil(pages.length * 0.5));
      Object.keys(cnt).forEach(function (k) { if (cnt[k] >= thr) drop[k] = 1; });
    }

    var lines = [];
    pages.forEach(function (ls) {
      ls.forEach(function (l) {
        var t = l.trim();
        if (!t) return;
        if (drop[t]) return;
        if (isNoise(t)) return;
        lines.push(t);
      });
    });

    // 行尾连字符断词：下一行小写开头才合并，避免误拼复合词
    var logical = [];
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      var nl = lines[i + 1] || '';
      if (/[A-Za-z]-$/.test(l) && /^[a-z]/.test(nl)) {
        logical.push(l.slice(0, -1) + nl);
        i++;
      } else {
        logical.push(l);
      }
    }

    var med = median(logical.map(function (l) { return l.length; }));
    var paras = [], buf = '';
    logical.forEach(function (l) {
      if (buf) buf += ' ' + l;
      else buf = l;
      var short = med > 0 && l.length < med * 0.78;
      var ended = /[.!?]["'\u201d\u2019)\]]?$/.test(l);
      if (short && ended) {
        paras.push(tidy(buf));
        buf = '';
      }
    });
    if (buf.trim()) paras.push(tidy(buf));
    return paras.filter(function (p) { return p.length > 1; });
  }

  function tidy(s) {
    return s.replace(/\s+/g, ' ')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/([(\[])\s+/g, '$1')
      .replace(/\s+([)\]])/g, '$1')
      .trim();
  }

  // 纯文本 → 段落
  function textToParas(text) {
    text = text.replace(/\r\n?/g, '\n');
    text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');        // markdown 标题
    text = text.replace(/\*\*|__|`{1,3}/g, '');
    text = text.replace(/^\s*>\s?/gm, '');
    text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
    text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    text = text.replace(/^\s*[-*+]\s+/gm, '');
    var chunks = text.split(/\n{2,}/);
    var out = [];
    chunks.forEach(function (c) {
      var t = tidy(c.replace(/\n/g, ' '));
      if (t.length > 1) out.push(t);
    });
    if (!out.length) {
      var t2 = tidy(text.replace(/\n/g, ' '));
      if (t2) out.push(t2);
    }
    return out;
  }

  // 歌词文本 → 段落（空行分段，段内保留换行，按行分句）
  function textToParasSong(text) {
    text = String(text).replace(/\r\n?/g, '\n');
    var out = [];
    text.split(/\n{2,}/).forEach(function (c) {
      var lines = c.split('\n').map(function (l) { return l.trim(); })
        .filter(function (l) { return l.length > 0; });
      if (lines.length) out.push(lines.join('\n'));
    });
    return out;
  }
  function songLines(t) {
    return String(t).split('\n').map(function (l) { return l.trim(); })
      .filter(function (l) { return l.length > 0; });
  }

  /* ---------------- 英文分句 ---------------- */
  var ABBR = /(?:^|[\s"'\u201c\u201d\u2018\u2019(\[])(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|Ft|vs|etc|cf|al|Fig|No|Inc|Ltd|Co|Corp|Gen|Sen|Rep|Gov|Capt|Lt|Col|Sgt|Rev|Hon|Pres|approx|appt|dept|est|vol|pp|ed|eds|trans|univ|assn|bros|dist|ave|blvd|rd|sq|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|Ph\.D|a\.m|p\.m|e\.g|i\.e|U\.S|U\.K)\.$/i;

  function splitSentences(text) {
    var t = String(text).replace(/\s+/g, ' ').trim();
    if (!t) return [];
    var out = [], buf = '', i = 0, n = t.length;
    while (i < n) {
      var c = t.charAt(i);
      buf += c;
      if (c === '.' || c === '!' || c === '?') {
        var j = i + 1;
        while (j < n && /["'”’)\]]/.test(t.charAt(j))) { buf += t.charAt(j); j++; }
        i = j - 1;
        var rest = t.slice(j);
        var nextOk = /^\s+["“'‘(\[]?[A-Z0-9]/.test(rest);
        if (!nextOk) { i++; continue; }
        var b = buf.trim();
        if (c === '.') {
          if (ABBR.test(b)) { i++; continue; }
          if (/(?:^|\s)[A-Z]\.$/.test(b) && !/[.!?]\s+[A-Z]/.test(b)) { i++; continue; }
          if (/\b\d+\.$/.test(b)) { i++; continue; }
        }
        out.push(b);
        buf = '';
        var k = j;
        while (k < n && /\s/.test(t.charAt(k))) k++;
        i = k;
        continue;
      }
      i++;
    }
    if (buf.trim()) out.push(buf.trim());

    var merged = [];
    out.forEach(function (s) {
      var prev = merged.length ? merged[merged.length - 1] : null;
      var prevEnded = prev && /[.!?]["'\u201d\u2019)\]]?$/.test(prev);
      var tiny = s.length <= 3 || /^[A-Za-z]\.$/.test(s);
      if (prev && (tiny || (!prevEnded && s.length < 34 && !/^[A-Z]/.test(s)))) {
        merged[merged.length - 1] = prev + ' ' + s;
      } else {
        merged.push(s);
      }
    });
    return merged.filter(function (s) { return /[A-Za-z\u4e00-\u9fa5]/.test(s); });
  }

  /* ---------------- PDF 解析 ---------------- */
  function linesFromItems(items) {
    var lines = [], cur = '', lastY = null, prevEndX = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it.str !== 'string') continue;
      if (!it.str) continue;
      var tr = it.transform || [10, 0, 0, 10, 0, 0];
      var y = tr[5], x = tr[4], h = Math.abs(tr[3]) || 10;
      if (lastY !== null && Math.abs(y - lastY) > h * 0.55) {
        if (cur.trim()) lines.push(cur);
        cur = '';
        prevEndX = null;
      }
      if (cur && prevEndX !== null && (x - prevEndX) > h * 0.2 &&
          !/\s$/.test(cur) && !/^\s/.test(it.str)) {
        cur += ' ';
      }
      cur += it.str;
      if (typeof it.width === 'number') prevEndX = x + it.width;
      lastY = y;
    }
    if (cur.trim()) lines.push(cur);
    return lines;
  }

  function parsePdf(file, onStep) {
    return new Promise(function (resolve, reject) {
      if (!window.pdfjsLib) { reject(new Error('PDF 解析库没加载好，刷新页面再试')); return; }
      var fr = new FileReader();
      fr.onload = function () {
        var task = window.pdfjsLib.getDocument({ data: new Uint8Array(fr.result), isEvalSupported: false });
        task.promise.then(function (pdf) {
          var pages = [], i = 1;
          function next() {
            if (i > pdf.numPages) { resolve(pages); return; }
            onStep(i, pdf.numPages);
            pdf.getPage(i).then(function (page) {
              page.getTextContent().then(function (tc) {
                pages.push(linesFromItems(tc.items));
                i++;
                setTimeout(next, 0);
              }).catch(reject);
            }).catch(reject);
          }
          next();
        }).catch(function (e) {
          reject(new Error('这个 PDF 打不开：' + (e && e.message ? e.message : '格式异常')));
        });
      };
      fr.onerror = function () { reject(new Error('文件读取失败')); };
      fr.readAsArrayBuffer(file);
    });
  }

  function readTextFile(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result || '')); };
      fr.onerror = function () { reject(new Error('文件读取失败')); };
      fr.readAsText(file);
    });
  }

  /* ---------------- 组装文章 ---------------- */
  function buildArticle(title, src, paras, kind) {
    var P = [], count = 0;
    paras.forEach(function (t) {
      var sents = kind === 'song' ? songLines(t) : splitSentences(t);
      if (!sents.length) return;
      if (count + sents.length > MAX_SENTS) {
        sents = sents.slice(0, Math.max(0, MAX_SENTS - count));
      }
      if (!sents.length) return;
      P.push(sents);
      count += sents.length;
    });
    if (!count) return null;
    return { id: newId(), title: title, src: src, cAt: new Date().toISOString(), paras: P, prog: {}, done: {}, kind: kind === 'song' ? 'song' : undefined };
  }

  function artStats(a) {
    var total = 0, ok = 0, half = 0, nw = 0;
    a.paras.forEach(function (sents, p) {
      sents.forEach(function (_, s) {
        total++;
        var r = a.prog[p + '-' + s];
        if (r && r.st === '熟') ok++;
        else if (r && r.st === '半熟') half++;
        else nw++;
      });
    });
    return { total: total, ok: ok, half: half, nw: nw };
  }

  function recOf(a, key) {
    var r = a.prog[key];
    if (!r) return { st: '生', due: '', reps: 0 };
    return r;
  }

  /* ---------------- 列表 ---------------- */
  function renderList() {
    var box = document.getElementById('artList');
    document.getElementById('libraryArt').hidden = !store.arts.length;
    if (!store.arts.length) {
      box.innerHTML = '<div class="empty">' + window.DECOR_LAZY.img('articles') +
        '<b>还没有导入文章</b>' +
        '点右上角「＋ 导入」，把 PDF 拖进来或直接粘贴正文，' +
        '我会抠掉页眉页脚、把断行接回去，再按句拆好。</div>';
      window.DECOR_LAZY.hydrate(box);
    } else {
      box.innerHTML = store.arts.map(function (a) {
        var s = artStats(a);
        var pct = s.total ? Math.round(s.ok / s.total * 100) : 0;
        return '<div class="card art-card" data-aid="' + esc(a.id) + '">' +
          '<h4>' + esc(a.title) + '</h4>' +
          '<div class="art-meta"><span>共 ' + s.total + ' 句</span><span>' + esc(a.src || '') + '</span></div>' +
          '<div class="art-bar"><i style="width:' + pct + '%"></i></div>' +
          '<div class="art-progress"><span>已熟 ' + s.ok + ' · 半熟 ' + s.half + ' · 生 ' + s.nw + '</span><span>' + pct + '%</span></div>' +
          '</div>';
      }).join('');
      box.querySelectorAll('[data-aid]').forEach(function (el) {
        el.addEventListener('click', function () { openArticle(el.getAttribute('data-aid')); });
      });
    }
    var all = artStatsAll();
    document.getElementById('artFoot').textContent = store.arts.length
      ? '共 ' + store.arts.length + ' 篇 · ' + all.total + ' 句 · 文件与进度都存在本机'
      : '支持文字版 PDF、TXT、Markdown 和直接粘贴';
    updateMe();
  }

  function artStatsAll() {
    var t = 0, ok = 0;
    store.arts.forEach(function (a) { var s = artStats(a); t += s.total; ok += s.ok; });
    return { total: t, ok: ok };
  }

  function updateMe() {
    var el = document.getElementById('mArts');
    if (el) el.textContent = store.arts.length + ' 篇';
  }

  function renderHomeEntry() {
    var box = document.getElementById('homeArt');
    if (!box) return;
    document.getElementById('libraryArt').hidden = !store.arts.length;
    if (!store.arts.length) {
      box.innerHTML = '<div class="card art-card" id="homeArtGo">' +
        '<h4>导入一篇文章开始背</h4>' +
        '<div class="art-meta" style="margin-bottom:0"><span>PDF / TXT / 粘贴正文</span><span>自动分句</span></div>' +
        '</div>';
      var go = document.getElementById('homeArtGo');
      if (go) go.addEventListener('click', function () { openImport(); });
      return;
    }
    /* 首页展示最后打开的那篇（正在背的），没打开过按导入时间 */
    var a = store.arts.slice().sort(function (x, y) {
      return String(y.lastAt || y.cAt || '').localeCompare(String(x.lastAt || x.cAt || ''));
    })[0];
    var s = artStats(a);
    var pct = s.total ? Math.round(s.ok / s.total * 100) : 0;
    box.innerHTML = '<div class="card art-card" id="homeArtGo">' +
      '<h4>' + esc(a.title) + '</h4>' +
      '<div class="art-meta"><span>' + s.total + ' 句</span><span>已熟 ' + s.ok + '</span><span>待背 ' + (s.nw + s.half) + '</span></div>' +
      '<div class="art-bar"><i style="width:' + pct + '%"></i></div>' +
      '</div>';
    var go2 = document.getElementById('homeArtGo');
    if (go2) go2.addEventListener('click', function () { openArticle(a.id); });
  }

  /* ---------------- 文章详情 ---------------- */
  var avMode = 'list';
  var showLiaison = localStorage.getItem('bcz_liaison_show') !== '0';
  function openArticle(id) {
    cur = store.arts.filter(function (a) { return a.id === id; })[0];
    if (!cur) return;
    cur.lastAt = new Date().toISOString();
    saveStore();
    armedDel = false;
    document.getElementById('avTitle').textContent = cur.title;
    document.getElementById('avBigTitle').textContent = cur.title;
    document.getElementById('avMore').textContent = '⋯';
    document.getElementById('articleView').classList.add('open');
    document.body.style.overflow = 'hidden';
    if (cur.pos) avMode = cur.pos.mode;
    renderAv();
    if (cur.pos && cur.pos.scroll > 0) {
      var bodyEl = document.getElementById('avBody');
      requestAnimationFrame(function () { bodyEl.scrollTop = cur.pos.scroll; });
    }
  }
  var posTimer = null;
  function savePos() {
    if (!cur) return;
    cur.pos = { mode: avMode, scroll: document.getElementById('avBody').scrollTop };
    saveStore();
  }
  document.getElementById('avBody').addEventListener('scroll', function () {
    if (!cur) return;
    clearTimeout(posTimer);
    posTimer = setTimeout(savePos, 400);
  }, { passive: true });
  function closeArticle() {
    savePos();
    document.getElementById('articleView').classList.remove('open');
    document.body.style.overflow = '';
    cur = null;
    renderList();
    renderHomeEntry();
  }
  function renderAv(keepScroll) {
    if (!cur) return;
    var prevScroll = keepScroll ? document.getElementById('avBody').scrollTop : 0;
    document.querySelectorAll('.av-tabs button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-avmode') === avMode);
    });
    var body = document.getElementById('avBody');
    var s = artStats(cur);
    var head = '<div class="art-meta" style="margin-bottom:14px">' +
      '<span>共 ' + s.total + ' 句</span><span>已熟 ' + s.ok + '</span>' +
      '<span>半熟 ' + s.half + '</span><span>生 ' + s.nw + '</span></div>';

    if (avMode === 'chain') {
      var stuck = cur.stuckParas || [];
      body.innerHTML = head + '<div class="art-meta" style="margin-bottom:6px"><span>看提示串完整篇，点段落看全文</span>' +
        (stuck.length ? '<span>卡住 ' + stuck.length + ' 段</span>' : '') + '</div>' +
        cur.paras.map(function (sents, p) {
          var hint = (sents[0] || '').split(/\s+/).slice(0, 4).join(' ');
          var isStuck = stuck.indexOf(p) >= 0;
          return '<div class="chain-para">' +
            '<div class="para-h">第 ' + (p + 1) + ' 段' + (isStuck ? ' · 卡住' : '') + '</div>' +
            '<div class="chain-hint" data-chain="' + p + '">' + esc(hint) + ' <span class="more">…</span></div>' +
            '<div class="chain-full" data-chainfull="' + p + '" hidden>' + esc(sents.join(' ')) + '</div>' +
            '<button class="chain-stuck' + (isStuck ? ' on' : '') + '" data-stuck="' + p + '">' +
            (isStuck ? '已标记卡住，点取消' : '这段卡住了') + '</button></div>';
        }).join('');
      body.querySelectorAll('[data-chain],[data-chainfull]').forEach(function (el) {
        el.addEventListener('click', function () {
          var p = el.getAttribute('data-chain') || el.getAttribute('data-chainfull');
          var full = body.querySelector('[data-chainfull="' + p + '"]');
          var hintEl = body.querySelector('[data-chain="' + p + '"]');
          var show = full.hidden;
          full.hidden = !show; hintEl.hidden = show;
        });
      });
      body.querySelectorAll('[data-stuck]').forEach(function (b) {
        b.addEventListener('click', function () {
          var p = +b.getAttribute('data-stuck');
          var arr = (cur.stuckParas || []).slice();
          var i = arr.indexOf(p);
          if (i >= 0) arr.splice(i, 1); else arr.push(p);
          cur.stuckParas = arr.length ? arr.sort(function (x, y) { return x - y; }) : undefined;
          saveStore();
          renderAv(true);
        });
      });
    } else if (avMode === 'read') {
      body.innerHTML = head + cur.paras.map(function (sents, p) {
        var txt = sents.join(' ');
        return '<div class="para">' +
          '<div class="para-h">第 ' + (p + 1) + ' 段 ' + speakBtn(txt) + '</div>' +
          '<p>' + (window.NOTES ? window.NOTES.highlightHtml(txt, cur.title) : esc(txt)) + '</p>' +
          '</div>';
      }).join('');
    } else {
      body.innerHTML = head + cur.paras.map(function (sents, p) {
        return '<div class="para">' +
          '<div class="para-h">第 ' + (p + 1) + ' 段</div>' +
          sents.map(function (t, sIdx) {
            var r = cur.prog[p + '-' + sIdx];
            var cls = r ? (r.st === '熟' ? ' st-ok' : (r.st === '半熟' ? ' st-half' : ' st-new')) : '';
            var lia = (showLiaison && cur.liaison) ? cur.liaison[p + '-' + sIdx] : null;
            var ann = lia && typeof lia === 'object' && Array.isArray(lia.tokens) && lia.tokens.length;
            return '<span class="sent' + cls + (ann ? ' annotated' : '') + '" data-p="' + p + '" data-s="' + sIdx + '">' +
              '<span class="idx">' + (p + 1) + '.' + (sIdx + 1) + '</span>' +
              (ann ? liaisonInlineHtml(lia)
                : (window.NOTES ? window.NOTES.highlightHtml(t, cur.title) : esc(t))) + speakBtn(t) + '</span>' +
              '<span class="sent-ops" data-ops="' + p + '-' + sIdx + '" hidden>' +
              '<button data-set="生">生</button><button data-set="半熟">半熟</button>' +
              '<button data-set="熟">熟</button>' + speakBtn(t) + '</span>' +
              (lia && typeof lia === 'string' ? liaisonHtml(lia) : '');
          }).join('') +
          '</div>';
      }).join('');
      /* 防误触：点行只展开/收起操作区，点明确按钮才改掌握度 */
      body.querySelectorAll('[data-p]').forEach(function (el) {
        el.addEventListener('click', function () {
          var ops = body.querySelector('[data-ops="' + el.getAttribute('data-p') + '-' + el.getAttribute('data-s') + '"]');
          var wasHidden = ops.hidden;
          body.querySelectorAll('.sent-ops').forEach(function (o) { o.hidden = true; });
          ops.hidden = !wasHidden;
        });
      });
      body.querySelectorAll('[data-ops] [data-set]').forEach(function (b) {
        b.addEventListener('click', function (e) {
          e.stopPropagation();
          var key = b.parentNode.getAttribute('data-ops').split('-');
          var el = body.querySelector('[data-p="' + key[0] + '"][data-s="' + key[1] + '"]');
          setSentSt(+key[0], +key[1], b.getAttribute('data-set'), el);
        });
      });
    }
    // 朗读按钮
    body.querySelectorAll('[data-say]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        speak(b.getAttribute('data-say'), 0.9, b);
      });
    });
    var lb = document.getElementById('avLiaison');
    if (lb) {
      lb.style.display = cur.kind === 'song' ? '' : 'none';
      lb.textContent = !cur.liaison ? '连读标注' : (liaisonIsOld() ? '升级标注' : (showLiaison ? '隐藏标注' : '显示标注'));
    }
    body.scrollTop = prevScroll;
    var due = dueCount(cur);
    document.getElementById('avStart').textContent = due > 0
      ? '开始逐句背诵'
      : '开始逐句背诵';
    /* 预合成前 5 句，后台串行、失败即停，不抢用户点击 */
    if (window.AI && window.AI.prefetch) {
      var first = [];
      cur.paras.forEach(function (sents) {
        sents.forEach(function (t) { if (first.length < 5) first.push(t); });
      });
      window.AI.prefetch(first, 0.9);
    }
  }

  var ST = { '生': 'new', '半熟': 'half', '熟': 'ok' };

  function setSentSt(p, sIdx, next, el) {
    var key = p + '-' + sIdx;
    var r = cur.prog[key];
    var iv = intervalFor(r ? r.streak : 0, next);
    cur.prog[key] = { st: next, due: addDays(today(), iv.days), reps: (r ? r.reps : 0) + 1, streak: iv.streak };
    saveStore();
    el.className = 'sent ' + (next === '熟' ? 'st-ok' : (next === '半熟' ? 'st-half' : 'st-new'));
    var s = artStats(cur);
    var meta = document.querySelector('#avBody .art-meta');
    if (meta) meta.innerHTML = '<span>共 ' + s.total + ' 句</span><span>已熟 ' + s.ok + '</span>' +
      '<span>半熟 ' + s.half + '</span><span>生 ' + s.nw + '</span>';
    var due = dueCount(cur);
    document.getElementById('avStart').textContent = due > 0
      ? '开始逐句背诵'
      : '开始逐句背诵';
  }

  function speakBtn(text) {
    if (!HAS_TTS) return '';
    var t = String(text).replace(/"/g, '').slice(0, 600);
    return '<button class="speak" data-say="' + esc(t) + '" aria-label="朗读">' + SPEAK_SVG + '</button>';
  }

  /* ---------------- 逐句会话 ---------------- */
  function dueCount(a) {
    var n = 0, t = today();
    a.paras.forEach(function (sents, p) {
      sents.forEach(function (_, s) {
        var r = a.prog[p + '-' + s];
        if (!r || !r.due || r.due <= t) n++;
      });
    });
    return n;
  }
  /* 复习优先：到期复习句按 due 升序在前；新句在后，有复习时每轮最多 8 句，
     无到期复习时新句可填满一轮。总上限 BATCH。 */
  var NEW_PER_ROUND = 8;
  function buildQueue(a) {
    var review = [], fresh = [], t = today();
    a.paras.forEach(function (sents, p) {
      sents.forEach(function (_, s) {
        var k = p + '-' + s;
        var r = a.prog[k];
        if (r && r.reps > 0) {
          if (r.due && r.due <= t) review.push({ p: p, s: s, k: k, due: r.due });
        } else {
          fresh.push({ p: p, s: s, k: k, due: '' });
        }
      });
    });
    review.sort(function (x, y) {
      if (x.due !== y.due) return x.due < y.due ? -1 : 1;
      return (x.p - y.p) || (x.s - y.s);
    });
    var q = review.slice(0, BATCH);
    var slots = BATCH - q.length;
    var newCap = review.length ? Math.min(NEW_PER_ROUND, slots) : slots;
    return q.concat(fresh.slice(0, Math.max(0, newCap)));
  }

  function startSes() {
    if (!cur) return;
    var q = buildQueue(cur);
    if (!q.length) { toast('这篇已经全部背熟了，可以换个时间再复习'); return; }
    ses = { a: cur, q: q, i: 0, revealed: false, rest: 0, requeue: {}, statByKey: {},
            stat: { '生': 0, '半熟': 0, '熟': 0 } };
    document.getElementById('artSes').classList.add('open');
    document.body.style.overflow = 'hidden';
    renderSes();
  }
  function closeSes() {
    document.getElementById('artSes').classList.remove('open');
    document.body.style.overflow = cur ? 'hidden' : '';
    ses = null;
    if (cur) { renderAv(); }
    renderList();
    renderHomeEntry();
  }

  function renderSes() {
    if (ses.i >= ses.q.length) { renderDone(); return; }
    var item = ses.q[ses.i];
    var sent = ses.a.paras[item.p][item.s];
    document.getElementById('asProgress').style.width = (ses.i / ses.q.length * 100) + '%';
    document.getElementById('asCount').textContent = (ses.i + 1) + '/' + ses.q.length;
    var words = sent.split(/\s+/).length;
    var show = words <= 4 ? 1 : (words <= 10 ? 2 : 3);
    var mode = maskMode();
    ses.clozeBlanks = null;
    var maskHtml;
    if (mode === 'cloze') {
      var cz = clozeSentence(sent);
      ses.clozeBlanks = cz.blanks;
      maskHtml = cz.html;
    } else if (mode === 'initial') {
      maskHtml = initialMask(sent);
    } else if (mode === 'next') {
      if (item.s > 0) {
        maskHtml = '<span class="prev-sent">' + esc(ses.a.paras[item.p][item.s - 1]) + '</span>' +
          '<span class="next-arrow">↓ 接着背</span>' + maskSentence(sent, 3);
      } else {
        maskHtml = '<span class="prev-sent prev-none">段落开头</span>' + maskSentence(sent, show);
      }
    } else if (mode === 'zh') {
      var hit = window.AI && window.AI.cached ? window.AI.cached(sent) : null;
      maskHtml = hit
        ? '<span class="mask-zh">' + esc(hit.translation) + '</span>'
        : '<span class="mask-zh-hint">这句还没有中文翻译。先点「看全句」→「AI 讲解」生成，之后就能用看中文回忆了。</span>';
    } else {
      maskHtml = maskSentence(sent, show);
    }
    document.getElementById('asBody').innerHTML =
      '<div class="face card fill">' +
         '<div class="ptag">第 ' + (item.p + 1) + ' 段 · 第 ' + (item.s + 1) + ' 句 · ' + words + ' 词' + (item.again ? ' · 再来一次' : '') + '</div>' +
        maskModesHtml(mode) +
        '<div class="mask-sent" id="maskBox">' + maskHtml + '</div>' +
        '<div class="ans-tools" id="maskTools">' + speakBtn(sent) + '</div>' +
        '<div id="asAnswer"></div>' +
      '</div>';
    document.querySelectorAll('[data-mask-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        try { localStorage.setItem('bcz_mask_mode', b.getAttribute('data-mask-mode')); } catch (e) {}
        renderSes();
      });
    });
    document.getElementById('asFoot').innerHTML =
      '<button class="btn btn-primary reveal-btn" id="asReveal">看全句</button>' +
      '<div class="grade" id="asGrade">' +
        '<button class="g1" data-st="生"><b>生</b><small>明天</small></button>' +
        '<button class="g2" data-st="半熟"><b>半熟</b><small>3 天后</small></button>' +
        '<button class="g3" data-st="熟"><b>熟</b><small>' + intervalFor((ses.a.prog[item.k] || {}).streak, '熟').days + ' 天后</small></button>' +
      '</div>';
    document.querySelectorAll('#maskTools [data-say]').forEach(function (b) {
      b.addEventListener('click', function () { speak(b.getAttribute('data-say'), 0.9, b); });
    });
    document.getElementById('asReveal').addEventListener('click', function () {
      ses.revealed = true;
      document.getElementById('maskBox').style.display = 'none';
      document.getElementById('maskTools').style.display = 'none';
      document.getElementById('asAnswer').innerHTML =
        '<div class="answer"><div class="sent-full">' + highlightCloze(sent, ses.clozeBlanks) + '</div>' +
        '<div class="ans-tools">' + speakBtn(sent) +
        '<button class="ai-explain-btn" id="asExplain">AI 讲解</button></div>' +
        '<div id="asExplainBox"></div></div>';
      document.getElementById('asReveal').style.display = 'none';
      document.getElementById('asGrade').classList.add('show');
      var sp = document.querySelectorAll('#asAnswer [data-say]');
      sp.forEach(function (b) {
        b.addEventListener('click', function () { speak(b.getAttribute('data-say'), 0.9, b); });
      });
      bindExplain(sent);
    });
    /* 预合成当前句 + 接下来几句，点喇叭时大概率已缓存 */
    if (window.AI && window.AI.prefetch) {
      window.AI.prefetch(ses.q.slice(ses.i, ses.i + 5).map(function (it) {
        return ses.a.paras[it.p][it.s];
      }), 0.9);
    }
    document.querySelectorAll('#asGrade [data-st]').forEach(function (b) {
      b.addEventListener('click', function () {
        var st = b.getAttribute('data-st');
        setProg(ses.a, item.k, st);
        /* 完成页计数按唯一句、取最后一次判定，复现不重复计数 */
        var prev = ses.statByKey[item.k];
        if (prev) ses.stat[prev]--;
        ses.statByKey[item.k] = st;
        ses.stat[st]++;
        /* 答「生」当轮复现：插到当前位置 +4，同一句最多复现 2 次 */
        if (st === '生' && (ses.requeue[item.k] || 0) < 2) {
          ses.requeue[item.k] = (ses.requeue[item.k] || 0) + 1;
          var at = Math.min(ses.i + 4, ses.q.length);
          ses.q.splice(at, 0, { p: item.p, s: item.s, k: item.k, due: item.due, again: true });
        }
        ses.i++;
        renderSes();
      });
    });
  }

  function explainHtml(data) {
    var html = '<div class="ai-box"><div class="ai-tr">' + esc(data.translation || '') + '</div>';
    if (data.points && data.points.length) {
      html += '<ul>' + data.points.map(function (pt) {
        return '<li><b>' + esc(pt.term) + '</b>　' + esc(pt.note) + '</li>';
      }).join('') + '</ul>';
    }
    if (data.grammar) html += '<div class="ai-gram">' + esc(data.grammar) + '</div>';
    return html + '</div>';
  }

  function bindExplain(sent) {
    var btn = document.getElementById('asExplain');
    var box = document.getElementById('asExplainBox');
    if (!btn || !box || !window.AI) return;
    var hit = window.AI.cached(sent);
    if (hit) {
      box.innerHTML = explainHtml(hit);
      btn.textContent = '已讲解';
      btn.disabled = true;
      return;
    }
    btn.addEventListener('click', function () {
      btn.disabled = true;
      btn.textContent = '讲解中…';
      window.AI.explain(sent).then(function (data) {
        if (!document.body.contains(box)) return;
        box.innerHTML = explainHtml(data);
        btn.textContent = '已讲解';
      }).catch(function (e) {
        toast(e && e.message ? e.message : 'AI 讲解失败');
        if (document.body.contains(btn)) {
          btn.disabled = false;
          btn.textContent = 'AI 讲解';
        }
      });
    });
  }


  /* ---------- 背诵模式：露前几词 / 随机挖空 / 看中文回忆 ---------- */
  var MASK_MODES = [['initial', '首字母'], ['head', '露前几词'], ['cloze', '随机挖空'], ['zh', '看中文'], ['next', '接下一句']];
  function maskMode() {
    try {
      var m = localStorage.getItem('bcz_mask_mode');
      return MASK_MODES.some(function (x) { return x[0] === m; }) ? m : 'head';
    } catch (e) { return 'head'; }
  }
  var STOP = { the:1, a:1, an:1, and:1, or:1, but:1, of:1, to:1, in:1, on:1, at:1,
               is:1, are:1, was:1, were:1, be:1, it:1, its:1, this:1, that:1,
               i:1, you:1, he:1, she:1, we:1, they:1, my:1, your:1, his:1, her:1,
               with:1, for:1, as:1, by:1, from:1, into:1, over:1, under:1, about:1, than:1, then:1, when:1, what:1, who:1, how:1, all:1, can:1, will:1, would:1, there:1, their:1, them:1, not:1, do:1, does:1, have:1, has:1 };
  /* 随机挖掉约 30% 实词，返回 { html, blanks:Set<词下标> } */
  function clozeSentence(text) {
    var words = text.split(/\s+/);
    var cand = [];
    words.forEach(function (w, i) {
      var core = w.replace(/[^A-Za-z'-]/g, '').toLowerCase();
      if (core.length >= 3 && !STOP[core]) cand.push(i);
    });
    var n = cand.length ? Math.max(1, Math.round(cand.length * 0.3)) : 0;
    // Fisher-Yates 洗牌取前 n
    for (var i = cand.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = cand[i]; cand[i] = cand[j]; cand[j] = t;
    }
    var blanks = {};
    cand.slice(0, n).forEach(function (i) { blanks[i] = true; });
    var html = words.map(function (w, i) {
      if (!blanks[i]) return esc(w);
      var core = w.replace(/[^A-Za-z0-9'-]/g, '');
      var px = Math.max(28, Math.min(90, 10 + core.length * 7));
      var trail = (w.match(/[^A-Za-z0-9'-]+$/) || [''])[0];
      return '<span class="cloze-blank" style="width:' + px + 'px"></span>' + esc(trail);
    }).join(' ');
    return { html: html, blanks: blanks };
  }
  /* 看全句时高亮被挖的词 */
  function highlightCloze(text, blanks) {
    return text.split(/\s+/).map(function (w, i) {
      return blanks && blanks[i] ? '<mark class="cloze-hl">' + esc(w) + '</mark>' : esc(w);
    }).join(' ');
  }
  function maskModesHtml(mode) {
    return '<div class="mask-modes">' + MASK_MODES.map(function (m) {
      return '<button data-mask-mode="' + m[0] + '"' + (m[0] === mode ? ' class="on"' : '') + '>' + m[1] + '</button>';
    }).join('') + '</div>';
  }

  function maskSentence(text, show) {
    return text.split(/\s+/).map(function (w, i) {
      if (i < show) return esc(w);
      var core = w.replace(/[^A-Za-z0-9'-]/g, '');
      var px = Math.max(9, Math.min(26, 8 + core.length * 1.6));
      return '<span class="mk">' + esc(w.charAt(0)) + '<i style="width:' + px + 'px"></i></span>';
    }).join(' ');
  }

  /* 首字母档：每词露首字母 + 下划线，≤2 字母短词直接显示，保留尾标点 */
  function initialMask(text) {
    return text.split(/\s+/).map(function (w) {
      var m = w.match(/^([^A-Za-z]*)([A-Za-z][A-Za-z'-]*)([^A-Za-z'-]*)$/);
      if (!m || m[2].length <= 2) return esc(w);
      var px = Math.max(14, Math.min(64, (m[2].length - 1) * 8));
      return esc(m[1]) + '<span class="mk">' + esc(m[2].charAt(0)) +
        '<i style="width:' + px + 'px"></i></span>' + esc(m[3]);
    }).join(' ');
  }

  function setProg(a, key, st) {
    var r = a.prog[key];
    var iv = intervalFor(r ? r.streak : 0, st);
    a.prog[key] = { st: st, due: addDays(today(), iv.days), reps: (r ? r.reps : 0) + 1, streak: iv.streak };
    saveStore();
  }

  function renderDone() {
    var s = ses.stat;
    var rest = dueCount(ses.a);
    document.getElementById('asProgress').style.width = '100%';
    document.getElementById('asBody').innerHTML =
      '<div class="done">' +
        window.DECOR_LAZY.img('reading','done-art') +
        '<h2>这一轮背完了</h2>' +
        '<p>本篇共 ' + artStats(ses.a).total + ' 句' + (rest ? '，还有 ' + rest + ' 句到期' : '，全部过关') + '</p>' +
        '<div class="nums">' +
          '<div><b style="color:var(--accent)">' + s['生'] + '</b><span>生</span></div>' +
          '<div><b style="color:var(--amber)">' + s['半熟'] + '</b><span>半熟</span></div>' +
          '<div><b style="color:var(--sage)">' + s['熟'] + '</b><span>熟</span></div>' +
        '</div>' +
        '<div class="acts">' +
          '<button class="btn btn-ghost" id="asDoneBack" style="flex:1">返回目录</button>' +
          '<button class="btn btn-primary" id="asDoneNext" style="flex:1">' + (rest ? '继续背 ' + Math.min(rest, BATCH) + ' 句' : '再刷一遍') + '</button>' +
        '</div>' +
      '</div>';
    document.getElementById('asFoot').innerHTML = '';
    window.DECOR_LAZY.hydrate(document.getElementById('asBody'));
    document.getElementById('asDoneBack').addEventListener('click', closeSes);
    document.getElementById('asDoneNext').addEventListener('click', function () {
      var a = ses.a;
      var q = buildQueue(a);
      if (!q.length) { closeSes(); return; }
      ses = { a: a, q: q, i: 0, revealed: false, rest: 0, requeue: {}, statByKey: {},
              stat: { '生': 0, '半熟': 0, '熟': 0 } };
      renderSes();
    });
  }

  /* ---------------- 导入面板 ---------------- */
  function openImport() {
    pending = null;
    editingId = null;
    document.getElementById('pasteBox').value = '';
    document.getElementById('prevBox').style.display = 'none';
    document.getElementById('impProgress').textContent = '';
    document.getElementById('impConfirm').textContent = '读取';
    document.getElementById('impConfirm').disabled = false;
    document.getElementById('importSheet').classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeImport() {
    document.getElementById('importSheet').classList.remove('open');
    document.body.style.overflow = '';
    setImportMode(false);
  }

  var fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.className = 'art-file-input';
  fileInput.accept = '.pdf,.txt,.md,text/plain,application/pdf';
  fileInput.style.display = 'none';
  document.body.appendChild(fileInput);

  function onProgress(msg) {
    document.getElementById('impProgress').textContent = msg;
  }

  function handleFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { onProgress('文件超过 20MB，先拆分一下'); return; }
    var isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    onProgress(isPdf ? '正在读取 PDF…' : '正在读取文本…');
    var job = isPdf
      ? parsePdf(file, function (i, n) { onProgress('正在解析第 ' + i + '/' + n + ' 页…'); })
        .then(function (pages) { return pdfPagesToParas(pages); })
      : readTextFile(file).then(function (txt) {
          if (txt.length > MAX_CHARS) txt = txt.slice(0, MAX_CHARS);
          return textToParas(txt);
        });
    job.then(function (paras) {
      var isSong = !isPdf && document.getElementById('songCheck').checked;
      if (isSong) paras = textToParasSong(paras.join('\n\n'));
      buildPreview(paras, isPdf ? 'PDF · ' + file.name : '文本 · ' + file.name, isSong ? 'song' : null);
    }).catch(function (e) {
      onProgress(e && e.message ? e.message : '解析失败');
    });
  }

  var revParas = null, revSrc = '', revClearArmed = false, revKind = null;
  var revEdited = false;   // 用户在校对页手动改过（自动清洗不许覆盖）
  var revCleanSeq = 0;     // 清洗请求序号，过期结果丢弃

  function buildPreview(paras, srcLabel, kind) {
    revKind = kind === 'song' ? 'song' : null;
    var rawParas = paras.slice();   // 含标题行/页眉的原始提取，交给 AI 识别
    var title = guessTitle(paras, srcLabel);
    // 第一行若明显是标题（短、无句末标点），从正文里摘掉，避免标题占一整句
    if (paras.length > 1) {
      var first = paras[0] || '';
      var looksTitle = first.length < 90 && first.split(/\s+/).length < 14 && !/[.!?]$/.test(first);
      if (looksTitle && first.replace(/[.:]$/, '') === title) paras = paras.slice(1);
    }
    revSrc = srcLabel;
    revParas = paras.slice();
    if (!revParas.length) revParas = [''];
    var art = buildArticle(title, srcLabel, revParas, revKind);
    if (!art) { onProgress('没找到可背的句子，可能这页是图片或排版异常'); return; }
    pending = art;
    editingId = null;
    var hint0 = document.querySelector('#importSheet .rev-hint');
    if (hint0) hint0.textContent = '识别结果，可以直接改。页眉页脚、粘在一起的段落，删掉或并入上一段就行。';
    onProgress('');
    document.getElementById('prevBox').style.display = 'block';
    document.getElementById('artTitleInput').value = title;
    revEdited = false;
    renderRev();
    setImportMode(true);
    document.getElementById('impConfirm').textContent = '导入这篇';
    if (revKind !== 'song') maybeAutoClean(rawParas, title);
  }

  /* AI 清洗（识别标题+正文）：自动与手动共用。
     自动跑时若用户中途手动编辑，结果丢弃，不覆盖。 */
  function runAiClean(auto, paras, titleHint) {
    if (!window.AI) return;
    var seq = ++revCleanSeq;
    var hint = document.querySelector('#importSheet .rev-hint');
    var hintBefore = hint ? hint.textContent : '';
    var btn = document.getElementById('revAiClean');
    if (hint) hint.textContent = 'AI 正在识别标题和正文…';
    if (btn) { btn.disabled = true; btn.textContent = 'AI 清洗中…'; }
    window.AI.clean(paras.slice(), titleHint || '').then(function (data) {
      if (seq !== revCleanSeq) return;
      if (auto && revEdited) {   // 清洗期间用户已手动改，保留用户版本
        if (hint) hint.textContent = hintBefore;
        renderRev();
        return;
      }
      if (!data || !Array.isArray(data.paras) || !data.paras.length) {
        throw new Error('AI 清洗返回为空，原文未动');
      }
      revParas = data.paras;
      if (data.title) document.getElementById('artTitleInput').value = data.title;
      if (hint) hint.textContent = 'AI 已识别标题和正文，请核对。页眉页脚、粘在一起的段落，删掉或并入上一段就行。';
      renderRev();
      toast(data.truncated ? '已清洗（内容过长，尾部已截断，请核对）' : '已清洗，请核对');
    }).catch(function (e) {
      if (seq !== revCleanSeq) return;
      if (hint) hint.textContent = hintBefore;
      toast((e && e.message ? e.message : 'AI 清洗失败，原文未动') +
        (auto ? '，可点「AI 清洗」重试' : ''));
      renderRev();   // 恢复按钮状态
    });
  }

  function maybeAutoClean(rawParas, title) {
    if (!window.AI || !window.AI.shouldAutoClean) return;
    var ok = window.AI.shouldAutoClean({
      configured: window.AI.configured(),
      edited: revEdited,
      editing: !!editingId
    });
    if (ok) runAiClean(true, rawParas, title);
  }

  /* 导入后编辑：复用校对页，段落文本回填，保存时重新分句 */
  function openEdit() {
    if (!cur) return;
    editingId = cur.id;
    pending = cur;
    revSrc = cur.src || '';
    revKind = cur.kind === 'song' ? 'song' : null;
    revParas = cur.paras.map(function (sents) { return sents.join(revKind === 'song' ? '\n' : ' '); });
    if (!revParas.length) revParas = [''];
    onProgress('');
    document.getElementById('prevBox').style.display = 'block';
    document.getElementById('artTitleInput').value = cur.title;
    revEdited = false; revCleanSeq++;
    var hint = document.querySelector('#importSheet .rev-hint');
    if (hint) hint.textContent = '直接改段落就行。保存后重新分句，没变过的句子保留原来的掌握度，改过的按生句算。';
    setImportMode(true);
    var h3 = document.querySelector('#importSheet h3');
    if (h3) h3.textContent = '编辑文章';
    document.getElementById('impConfirm').textContent = '保存修改';
    document.getElementById('importSheet').classList.add('open');
    document.body.style.overflow = 'hidden';
    renderRev();
  }

  /* 按句子原文匹配，把旧掌握度搬到新分句上（同文多句按出现顺序配对） */
  function remapProg(oldArt, newParas) {
    var pool = {};
    oldArt.paras.forEach(function (sents, p) {
      sents.forEach(function (t, i) {
        var r = oldArt.prog[p + '-' + i];
        if (!r) return;
        var k = t.replace(/\s+/g, ' ').trim();
        (pool[k] = pool[k] || []).push(r);
      });
    });
    var prog = {};
    newParas.forEach(function (sents, p) {
      sents.forEach(function (t, i) {
        var k = t.replace(/\s+/g, ' ').trim();
        if (pool[k] && pool[k].length) prog[p + '-' + i] = pool[k].shift();
      });
    });
    return prog;
  }

  function endEdit() {
    editingId = null; pending = null; revParas = null;
    document.getElementById('prevBox').style.display = 'none';
    closeImport();
    if (document.getElementById('articleView').classList.contains('open')) {
      document.body.style.overflow = 'hidden';
    }
  }

  /* 识别完成后收起上传区，让校对稿占据整个面板 */
  function setImportMode(on) {
    var h3 = document.querySelector('#importSheet h3');
    var sub = document.querySelector('#importSheet .sub');
    var or = document.querySelector('#importSheet .or');
    var dz = document.getElementById('dropZone');
    var pb = document.getElementById('pasteBox');
    if (h3) h3.textContent = on ? '校对识别结果' : '导入文章';
    [sub, or, dz, pb].forEach(function (el) {
      if (el) el.style.display = on ? 'none' : '';
    });
  }

  /* 校对：段落可直接改、可删、可并入上一段 */
  function renderRev() {
    var body = document.getElementById('revBody');
    if (!revParas || !revParas.length) revParas = [''];
    var html = revParas.map(function (t, i) {
      return '<div class="rev-item">' +
        '<div class="rev-h"><span class="rev-no">§' + (i + 1) + '</span>' +
        (i > 0 ? '<button class="rev-act" data-act="up" data-i="' + i + '">并入上段</button>' : '') +
        '<button class="rev-act del" data-act="del" data-i="' + i + '">删除</button></div>' +
        '<textarea class="rev-ta" data-i="' + i + '" spellcheck="false">' + esc(t) + '</textarea>' +
        '</div>';
    }).join('') +
      '<div class="rev-foot"><button class="rev-act" data-act="add">＋ 追加一段</button>' +
      '<button class="rev-act" data-act="ai-clean" id="revAiClean">AI 清洗</button>' +
      '<button class="rev-act del" id="revClear">清空全部</button></div>';
    body.innerHTML = html;
    body.querySelectorAll('.rev-ta').forEach(autoGrow);
    requestAnimationFrame(function () {
      body.querySelectorAll('.rev-ta').forEach(autoGrow);
    });
    revStats();
  }

  function autoGrow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.max(24, ta.scrollHeight) + 'px';
  }

  function revStats() {
    var n = 0;
    revParas.forEach(function (t) { n += (revKind === 'song' ? songLines(t) : splitSentences(t)).length; });
    var el = document.getElementById('revStat');
    if (el) el.textContent = revParas.length + ' 段 · ' + n + ' 句';
    var btn = document.getElementById('impConfirm');
    if (btn && pending) btn.disabled = !n;
  }

  function guessTitle(paras, srcLabel) {
    var first = paras[0] || '';
    if (first && first.length < 90 && first.split(/\s+/).length < 14) return first.replace(/[.:]$/, '');
    return (srcLabel || '未命名文章').replace(/^\S+\s·\s/, '').replace(/\.(pdf|txt|md)$/i, '');
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    var rb = document.getElementById('revBody');
    rb.addEventListener('input', function (e) {
      var ta = e.target;
      if (!ta || ta.tagName !== 'TEXTAREA' || ta.className.indexOf('rev-ta') < 0) return;
      revEdited = true;
      revParas[+ta.dataset.i] = ta.value;
      autoGrow(ta);
      revStats();
    });
    rb.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.rev-act') : null;
      if (!b) return;
      var act = b.dataset.act;
      var i = b.dataset.i !== undefined ? +b.dataset.i : -1;
      if (act === 'ai-clean') {
        if (!window.AI) return;
        if (!revParas.join('').trim()) { toast('先有内容再清洗'); return; }
        runAiClean(false, revParas,
          (document.getElementById('artTitleInput').value || '').trim());
      }
      else if (act === 'del') {
        revEdited = true;
        if (b.dataset.armed !== '1') {
          b.dataset.armed = '1'; b.textContent = '确定？';
          setTimeout(function () { b.dataset.armed = '0'; if (b.parentNode) b.textContent = '删除'; }, 2600);
          return;
        }
        revParas.splice(i, 1); renderRev();
      }
      else if (act === 'up') {
        revEdited = true;
        revParas[i - 1] = (revParas[i - 1] + ' ' + revParas[i]).replace(/\s+/g, ' ').trim();
        revParas.splice(i, 1); renderRev();
      } else if (act === 'add') {
        revEdited = true;
        revParas.push(''); renderRev();
        var tas = rb.querySelectorAll('.rev-ta');
        if (tas.length) tas[tas.length - 1].focus();
      } else if (act === 'clear') {
        revEdited = true;
        if (!revClearArmed) {
          revClearArmed = true;
          b.textContent = '确定清空？';
          setTimeout(function () { revClearArmed = false; if (b.parentNode) b.textContent = '清空全部'; }, 3000);
          return;
        }
        revClearArmed = false;
        revParas = [''];
        renderRev();
      }
    });
    document.getElementById('artTitleInput').addEventListener('input', function () {
      revEdited = true;
    });
    document.getElementById('btnImportArt').addEventListener('click', openImport);
    document.getElementById('impCancel').addEventListener('click', function () {
      if (editingId) { endEdit(); return; }
      if (pending) { pending = null; revParas = null; document.getElementById('prevBox').style.display = 'none';
        setImportMode(false); document.getElementById('impConfirm').textContent = '读取'; return; }
      closeImport();
    });
    var dz = document.getElementById('dropZone');
    dz.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      handleFile(f);
      fileInput.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('hot'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('hot'); });
    });
    dz.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleFile(f);
    });
    document.getElementById('impConfirm').addEventListener('click', function () {
      if (!pending) {
        var txt = document.getElementById('pasteBox').value.trim();
        if (!txt) { onProgress('先选个文件，或者把正文粘贴进来'); return; }
        if (txt.length > MAX_CHARS) { onProgress('文本太长，先截到 25 万字符以内'); return; }
        onProgress('正在清理并分句…');
        var isSong = document.getElementById('songCheck').checked;
        setTimeout(function () {
          if (isSong) buildPreview(textToParasSong(txt), '歌词 · ' + today(), 'song');
          else buildPreview(textToParas(txt), '粘贴 · ' + today());
        }, 30);
        return;
      }
      var title = (document.getElementById('artTitleInput').value || '').trim();
      var clean = revParas.map(function (t) { return t.trim(); })
        .filter(function (t) { return revKind === 'song' ? t.length > 0 : t.length > 2; });
      if (editingId) {
        var target = store.arts.filter(function (a) { return a.id === editingId; })[0];
        if (!target) { endEdit(); return; }
        var rebuilt = buildArticle(title || target.title || '未命名文章', target.src, clean, revKind);
        if (!rebuilt) { onProgress('改完以后没有可背的句子了'); return; }
        target.title = rebuilt.title;
        target.kind = rebuilt.kind;
        if (revKind === 'song') target.liaison = undefined;
        target.stuckParas = undefined;
        target.prog = remapProg(target, rebuilt.paras);
        target.paras = rebuilt.paras;
        saveStore();
        endEdit();
        if (cur && cur.id === target.id) {
          document.getElementById('avTitle').textContent = target.title;
          document.getElementById('avBigTitle').textContent = target.title;
          renderAv();
        }
        renderList();
        renderHomeEntry();
        toast('已保存修改');
        return;
      }
      var art = buildArticle(title || pending.title || '未命名文章', revSrc, clean, revKind);
      if (!art) { onProgress('改完以后没有可背的句子了'); return; }
      store.arts.unshift(art);
      saveStore();
      var id = art.id;
      pending = null; revParas = null;
      closeImport();
      toast('已导入，正在打开');
      openArticle(id);
      renderList();
      renderHomeEntry();
    });
    document.getElementById('avVocab').addEventListener('click', extractVocab);
    document.getElementById('avLiaison').addEventListener('click', genLiaison);
    document.getElementById('vocabCancel').addEventListener('click', closeVocabSheet);
    document.getElementById('vocabConfirm').addEventListener('click', confirmVocab);
    document.getElementById('avBack').addEventListener('click', closeArticle);
    document.getElementById('avEdit').addEventListener('click', openEdit);
    document.getElementById('avStart').addEventListener('click', startSes);
    document.getElementById('asClose').addEventListener('click', closeSes);
    document.querySelectorAll('.av-tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        avMode = b.getAttribute('data-avmode');
        renderAv();
      });
    });
    document.getElementById('avMore').addEventListener('click', function () {
      if (!cur) return;
      var btn = this;
      if (!armedDel) {
        armedDel = true;
        btn.textContent = '删除?';
        setTimeout(function () { armedDel = false; btn.textContent = '⋯'; }, 3500);
        return;
      }
      armedDel = false;
      var id = cur.id;
      store.arts = store.arts.filter(function (a) { return a.id !== id; });
      saveStore();
      btn.textContent = '⋯';
      closeArticle();
      toast('已删除这篇文章');
    });
  }


  function liaisonHtml(v) {
    if (typeof v === 'string') return '<span class="liaison-note">' + esc(v) + '</span>';
    return '';
  }
  /* 标注直接长在原文上：逐词列布局，上音标、下原词，连读弧线跨词 */
  function liaisonInlineHtml(v) {
    var arc = '<svg class="lw-arc" viewBox="0 0 20 9" aria-hidden="true">' +
      '<path d="M1 1 Q10 9 19 1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    return v.tokens.map(function (t, i) {
      return '<span class="lw' + (t.stress ? ' stress' : '') + (t.weak ? ' weak' : '') + '">' +
        '<span class="lw-ipa">' + (t.ipa ? esc(t.ipa) : '') + '</span>' +
        '<span class="lw-w">' + esc(t.w) + '</span></span>' +
        (t.link && i < v.tokens.length - 1 ? arc : '');
    }).join(' ');
  }
  function liaisonIsOld() {
    if (!cur || !cur.liaison) return false;
    return Object.keys(cur.liaison).some(function (k) { return typeof cur.liaison[k] === 'string'; });
  }
  /* ---------------- 连读标注 ---------------- */
  function genLiaison() {
    if (!cur || cur.kind !== 'song') return;
    if (cur.liaison && !liaisonIsOld()) {
      showLiaison = !showLiaison;
      localStorage.setItem('bcz_liaison_show', showLiaison ? '1' : '0');
      renderAv(true);
      return;
    }
    if (!window.AI || !window.AI.liaison) { toast('AI 还没配置'); return; }
    var btn = document.getElementById('avLiaison');
    var flat = [];
    cur.paras.forEach(function (sents, p) {
      sents.forEach(function (t, i) { flat.push({ key: p + '-' + i, line: t }); });
    });
    var batches = [];
    for (var i = 0; i < flat.length; i += 20) batches.push(flat.slice(i, i + 20));
    btn.disabled = true;
    var notes = {}, done = 0;
    function next() {
      if (done >= batches.length) {
        cur.liaison = notes;
        showLiaison = true;
        localStorage.setItem('bcz_liaison_show', '1');
        saveStore();
        btn.disabled = false;
        renderAv(true);
        toast('连读标注好了');
        return;
      }
      btn.textContent = '标注中 ' + (done + 1) + '/' + batches.length + '…';
      var batch = batches[done];
      window.AI.liaison(batch.map(function (x) { return x.line; })).then(function (data) {
        (data.notes || []).forEach(function (n, j) {
          if (n && batch[j]) notes[batch[j].key] = n;
        });
        done++;
        next();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = '连读标注';
        toast(e && e.message ? e.message : '标注失败，再试一次');
      });
    }
    next();
  }

  /* ---------------- 问一问 ---------------- */
  var pendingQa = null;

  function extractVocab() {
    if (!cur) return;
    document.getElementById('vocabList').innerHTML = '';
    document.getElementById('vocabConfirm').textContent = '提问';
    document.getElementById('vocabSheet').classList.add('open');
    setTimeout(function () { document.getElementById('qaInput').focus(); }, 60);
  }

  function closeVocabSheet() {
    document.getElementById('vocabSheet').classList.remove('open');
    pendingQa = null;
  }

  function confirmVocab() {
    var btn = document.getElementById('vocabConfirm');
    if (pendingQa) {
      if (window.NOTES && window.NOTES.addQaNote) {
        window.NOTES.addQaNote(pendingQa, cur ? cur.title : '');
        toast('已存为笔记');
      }
      closeVocabSheet();
      return;
    }
    var q = document.getElementById('qaInput').value.trim();
    if (!q) { toast('先写下你的问题'); return; }
    if (!window.AI || !window.AI.qa) { toast('AI 还没配置'); return; }
    btn.disabled = true;
    btn.textContent = '思考中…';
    window.AI.qa(q, cur ? cur.title : '').then(function (data) {
      pendingQa = { question: q, title: data.title, answer: data.answer, example: data.example };
      document.getElementById('vocabList').innerHTML =
        '<div style="padding:12px 0"><b>' + esc(data.title) + '</b>' +
        '<p style="white-space:pre-wrap;line-height:1.9">' + esc(data.answer) + '</p>' +
        (data.example ? '<p style="white-space:pre-wrap;font-style:italic;line-height:1.9">' + esc(data.example) + '</p>' : '') +
        '</div>';
      btn.textContent = '存为笔记';
    }).catch(function (e) {
      toast(e && e.message ? e.message : '提问失败');
      btn.textContent = '提问';
    }).then(function () { btn.disabled = false; });
  }

  /* ---------------- 对外 ---------------- */
  window.ART = {
    refresh: function () { if (cur) renderAv(true); },
    renderList: renderList,
    renderHomeEntry: renderHomeEntry,
    dump: function () { return store.arts; },
    /* 返回丢弃的不合规文章数 */
    load: function (arts) {
      if (!arts || !arts.length) return 0;
      var cleaned = sanitizeArts(arts);
      store.arts = cleaned.arts;
      saveStore();
      renderList();
      renderHomeEntry();
      return cleaned.dropped;
    },
    count: function () { return store.arts.length; },
    debug: { parsePdf: parsePdf, pdfPagesToParas: pdfPagesToParas,
             splitSentences: splitSentences, textToParas: textToParas,
             buildArticle: buildArticle, remapProg: remapProg,
             sanitizeArticle: sanitizeArticle, sanitizeArts: sanitizeArts }
  };

  bind();
  renderList();
  renderHomeEntry();
})();
