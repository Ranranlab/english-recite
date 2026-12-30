/* ============================================================
   划词/划句问 AI + 我的笔记
   选中英文 → 浮动「问 AI」→ 讲解弹层 → 存为笔记
   词组类同时进词条库；原文里已存的 selection 高亮标记
   ============================================================ */
(function () {
  'use strict';

  var NKEY = 'bcz_notes_v1';
  /* 允许划选的区域：通读段落、句子列表、逐句全句、词条卡例句/列表例句 */
  var AREA_SEL = '.para p, .sent, .sent-full, .answer .ex, .list-body p';

  function escHtml(s) {
    return typeof esc === 'function' ? esc(s)
      : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
          .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function say(msg) { if (typeof toast === 'function') toast(msg); }

  /* ---------------- 笔记库 ---------------- */
  var ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  function validId(id) { return typeof id === 'string' && ID_RE.test(id); }
  function limitStr(v, max) { return String(v == null ? '' : v).slice(0, max); }
  function validIso(v) {
    if (typeof v !== 'string') return false;
    var m = v.match(/^(\d{4})-(\d{2})-(\d{2})(T|$)/);
    if (!m) return false;
    var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 &&
      dt.getUTCDate() === +m[3];
  }
  /* strictId: 导入备份时 id 不合规丢弃该条；本地新建允许生成 */
  function sanitizeNote(n, strictId) {
    n = n || {};
    var selection = limitStr(n.selection, 500).trim();
    if (!selection) return null;
    if (strictId && n.id != null && !validId(n.id)) return null;
    return {
      id: validId(n.id) ? n.id
        : 'n' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100),
      kind: n.kind === '句式' ? '句式' : '词组',
      title: limitStr(n.title || selection, 200),
      ipa: limitStr(n.ipa || '—', 100),
      selection: selection,
      sentence: limitStr(n.sentence, 2000),
      cn: limitStr(n.cn, 5000),
      detail: limitStr(n.detail, 5000),
      example: limitStr(n.example, 2000),
      src: limitStr(n.src, 200),
      at: validIso(n.at) ? n.at : new Date().toISOString()
    };
  }
  function loadNotes() {
    try {
      var o = JSON.parse(localStorage.getItem(NKEY) || '[]');
      if (!Array.isArray(o)) return [];
      return o.map(sanitizeNote).filter(Boolean);
    } catch (e) { return []; }
  }
  var notes = loadNotes();
  function saveNotes() {
    try { localStorage.setItem(NKEY, JSON.stringify(notes)); } catch (e) {}
  }
  function noteKey(n) {
    return (n.selection + '|' + n.sentence).toLowerCase().replace(/\s+/g, ' ');
  }
  /* 返回新增的笔记；已存在返回 null */
  function addNote(raw) {
    var n = sanitizeNote(raw);
    if (!n) return null;
    var key = noteKey(n);
    for (var i = 0; i < notes.length; i++) {
      if (noteKey(notes[i]) === key) return null;
    }
    notes.unshift(n);
    saveNotes();
    renderNotes();
    return n;
  }
  function removeNote(id) {
    var target = notes.filter(function (n) { return n.id === id; })[0];
    var before = notes.length;
    notes = notes.filter(function (n) { return n.id !== id; });
    if (notes.length !== before) {
      saveNotes(); renderNotes();
      /* 删笔记同步删对应自定义词条（词组类） */
      if (target && target.kind === '词组' && window.VOCAB && window.VOCAB.removeByTerm) {
        if (!window.VOCAB.removeByTerm(target.title)) window.VOCAB.removeByTerm(target.selection);
      }
    }
    return notes.length !== before;
  }
  function removeByTerm(term) {
    var key = String(term || '').trim().toLowerCase();
    if (!key) return false;
    var before = notes.length;
    notes = notes.filter(function (n) {
      return n.title.trim().toLowerCase() !== key && n.selection.trim().toLowerCase() !== key;
    });
    if (notes.length !== before) { saveNotes(); renderNotes(); refreshArticle(); }
    return notes.length !== before;
  }
  /* 返回 {added, dropped}：dropped 为 id 不合规被丢弃的笔记数 */
  function mergeNotes(list) {
    var added = 0, dropped = 0;
    (Array.isArray(list) ? list.slice(0, 2000) : []).slice().reverse().forEach(function (raw) {
      if (raw && raw.id != null && !validId(raw.id)) { dropped++; return; }
      if (addNote(raw)) added++;
    });
    return { added: added, dropped: dropped };
  }

  /* ---------------- 原文高亮 ---------------- */
  /* 把该文章已存笔记的 selection 高亮；纯文本进、HTML 出，先转义后拼 mark */
  function highlightHtml(text, srcTitle) {
    var plain = String(text || '');
    var cands = notes.filter(function (n) {
      return n.selection && (!srcTitle || n.src === srcTitle);
    });
    if (!cands.length || !plain) return escHtml(plain);
    var lower = plain.toLowerCase();
    var hits = [];
    cands.forEach(function (n) {
      var needle = n.selection.toLowerCase().replace(/\s+/g, ' ');
      var from = 0, count = 0;
      while (count < 3) {
        var idx = lower.indexOf(needle, from);
        if (idx < 0) break;
        var before = idx > 0 ? plain.charAt(idx - 1) : ' ';
        var after = plain.charAt(idx + needle.length) || ' ';
        /* 整词边界附近：两侧不能是字母（selection 本身以字母开头/结尾时才要求） */
        var okBefore = !/[A-Za-z]/.test(needle.charAt(0)) || !/[A-Za-z]/.test(before);
        var okAfter = !/[A-Za-z]/.test(needle.charAt(needle.length - 1)) || !/[A-Za-z]/.test(after);
        if (okBefore && okAfter) {
          hits.push({ start: idx, end: idx + needle.length, id: n.id });
          count++;
        }
        from = idx + 1;
      }
    });
    if (!hits.length) return escHtml(plain);
    hits.sort(function (a, b) {
      return a.start - b.start || (b.end - b.start) - (a.end - a.start);
    });
    var html = '', pos = 0;
    hits.forEach(function (h) {
      if (h.start < pos) return;               // 与已接受的高亮重叠，跳过
      html += escHtml(plain.slice(pos, h.start));
      html += '<mark class="note-hl" data-note="' + escHtml(h.id) + '">' +
        escHtml(plain.slice(h.start, h.end)) + '</mark>';
      pos = h.end;
    });
    html += escHtml(plain.slice(pos));
    return html;
  }

  function speakBtnHtml(text) {
    var t = String(text || '').replace(/"/g, '').slice(0, 600);
    if (!t) return '';
    var svg = (typeof SPEAK_SVG !== 'undefined') ? SPEAK_SVG : '';
    return '<button class="speak" data-say="' + escHtml(t) + '" aria-label="朗读">' + svg + '</button>';
  }
  function bindSpeak(root) {
    root.querySelectorAll('[data-say]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (typeof speak === 'function') speak(b.getAttribute('data-say'), 0.9, b);
      });
    });
  }

  /* ---------------- 笔记列表（词条 tab） ---------------- */
  function renderNotes() {
    var box = document.getElementById('notesBox');
    if (!box) return;
    if (!notes.length) {
      box.innerHTML = '<div class="note-empty">' + window.DECOR_LAZY.img('notes') + '还没有笔记。读文章时选中不懂的词或句式，点「问 AI」，讲解就能存到这里。</div>';
      window.DECOR_LAZY.hydrate(box);
      return;
    }
    box.innerHTML = notes.map(function (n) {
      return '<div class="note-item" data-note-item="' + escHtml(n.id) + '">' +
        '<div class="note-head">' +
          '<span class="tag">' + escHtml(n.kind) + '</span>' +
          '<span class="note-title">' + escHtml(n.title) + '</span>' + speakBtnHtml(n.title) +
          (n.ipa && n.ipa !== '—' ? '<span class="ipa">' + escHtml(n.ipa) + '</span>' : '') +
        '</div>' +
        '<div class="note-cn">' + escHtml(n.cn) +
          (n.src ? '<span class="note-src"> · ' + escHtml(n.src) + '</span>' : '') + '</div>' +
        '<div class="note-body">' +
          (n.detail ? '<p>' + escHtml(n.detail) + '</p>' : '') +
          (n.example ? '<p class="note-ex">' + escHtml(n.example) + speakBtnHtml(n.example) + '</p>' : '') +
          (n.sentence && n.sentence !== n.example
            ? '<p class="note-sent">原句：' + escHtml(n.sentence) + '</p>' : '') +
          '<button class="rev-act del" data-note-del="' + escHtml(n.id) + '">删除这条笔记</button>' +
        '</div></div>';
    }).join('');
    bindSpeak(box);
    box.querySelectorAll('[data-note-item]').forEach(function (el) {
      el.addEventListener('click', function () { el.classList.toggle('open'); });
    });
    box.querySelectorAll('[data-note-del]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        removeNote(b.getAttribute('data-note-del'));
        refreshArticle();
        say('笔记已删除');
      });
    });
  }

  function refreshArticle() {
    if (window.ART && window.ART.refresh) window.ART.refresh();
  }

  /* ---------------- 讲解弹层 ---------------- */
  var sheet = document.createElement('div');
  sheet.id = 'askSheet';
  sheet.innerHTML =
    '<div class="sheet"><div class="sheet-grab"></div>' +
    '<div id="askBody"></div>' +
    '<div class="sheet-foot">' +
      '<button class="btn btn-ghost" id="askClose" style="flex:0 0 auto;padding:13px 20px">关闭</button>' +
      '<button class="btn btn-primary" id="askSave">存为笔记</button>' +
    '</div></div>';
  document.body.appendChild(sheet);

  var pendingAsk = null;   // {selection, sentence, src, data}

  function closeSheet() {
    sheet.classList.remove('open');
    pendingAsk = null;
  }
  document.getElementById('askClose').addEventListener('click', closeSheet);
  sheet.addEventListener('click', function (e) {
    if (e.target === sheet) closeSheet();
  });

  function askHeadHtml(selection, sentence) {
    return '<div class="ask-sel"><mark class="note-hl">' + escHtml(selection) + '</mark>' + speakBtnHtml(selection) + '</div>' +
      (sentence && sentence !== selection
        ? '<div class="ask-sent">' + escHtml(sentence) + '</div>' : '');
  }
  function askResultHtml(d, sentence) {
    return '<div class="ask-kind"><span class="tag">' + escHtml(d.kind) + '</span>' +
      '<span class="ask-title">' + escHtml(d.title) + '</span>' + speakBtnHtml(d.title) +
      (d.ipa && d.ipa !== '—' ? '<span class="ipa">' + escHtml(d.ipa) + '</span>' : '') +
      '</div>' +
      '<div class="ask-cn">' + escHtml(d.cn) + '</div>' +
      (d.detail ? '<div class="ask-detail">' + escHtml(d.detail) + '</div>' : '') +
      (d.example && d.example.replace(/\b\d+\b/g,'').replace(/[^a-z]/gi,'').toLowerCase() !== String(sentence || '').replace(/\b\d+\b/g,'').replace(/[^a-z]/gi,'').toLowerCase() ? '<div class="ask-ex">' + escHtml(d.example) + speakBtnHtml(d.example) + '</div>' : '');
  }

  function openAsk(selection, sentence, src) {
    hideFab();
    pendingAsk = { selection: selection, sentence: sentence, src: src || '', data: null };
    var body = document.getElementById('askBody');
    var saveBtn = document.getElementById('askSave');
    saveBtn.style.display = '';
    saveBtn.disabled = true;
    saveBtn.onclick = null;
    saveBtn.textContent = '存为笔记';
    body.innerHTML = askHeadHtml(selection, sentence) +
      '<div class="ask-loading">讲解中…</div>';
    bindSpeak(body);
    sheet.classList.add('open');
    if (!window.AI) {
      body.innerHTML = askHeadHtml(selection, sentence) +
        '<div class="ask-loading">AI 还没准备好</div>';
      return;
    }
    window.AI.ask(selection, sentence, src).then(function (data) {
      if (!pendingAsk || pendingAsk.selection !== selection) return;
      pendingAsk.data = data;
      body.innerHTML = askHeadHtml(selection, sentence) + askResultHtml(data, sentence);
      bindSpeak(body);
      saveBtn.disabled = false;
    }).catch(function (e) {
      if (!pendingAsk || pendingAsk.selection !== selection) return;
      body.innerHTML = askHeadHtml(selection, sentence) +
        '<div class="ask-loading">' +
        escHtml(e && e.message ? e.message : 'AI 讲解失败，再试一次') + '</div>';
    });
  }

  /* 点击已有高亮：直接看存好的笔记，不调用 AI */
  function openSaved(note) {
    hideFab();
    pendingAsk = null;
    var body = document.getElementById('askBody');
    var saveBtn = document.getElementById('askSave');
    body.innerHTML = askHeadHtml(note.selection, note.sentence) +
      askResultHtml(note, note.sentence) +
      (note.src ? '<div class="ask-src">来自《' + escHtml(note.src) + '》</div>' : '');
    bindSpeak(body);
    saveBtn.style.display = '';
    saveBtn.disabled = false;
    saveBtn.textContent = '删除这条笔记';
    saveBtn.onclick = function () {
      removeNote(note.id);
      saveBtn.onclick = null;
      closeSheet();
      refreshArticle();
      say('笔记已删除');
    };
    sheet.classList.add('open');
  }

  function clozeOf(example, selection, title) {
    var ex = String(example || '');
    var tries = [selection, title];
    for (var i = 0; i < tries.length; i++) {
      var t = String(tries[i] || '').trim();
      if (!t) continue;
      var idx = ex.toLowerCase().indexOf(t.toLowerCase());
      if (idx >= 0) return ex.slice(0, idx) + '____' + ex.slice(idx + t.length);
    }
    return ex;
  }

  document.getElementById('askSave').addEventListener('click', function () {
    if (!pendingAsk || !pendingAsk.data) return;
    var d = pendingAsk.data;
    var btn = this;
    var addedNote = addNote({
      kind: d.kind, title: d.title, ipa: d.ipa,
      selection: pendingAsk.selection, sentence: pendingAsk.sentence,
      cn: d.cn, detail: d.detail, example: d.example, src: pendingAsk.src
    });
    if (d.kind === '词组' && window.VOCAB) {
      var added = window.VOCAB.addItems([{
        term: d.title, type: '词组', ipa: d.ipa, cn: d.cn, en: '',
        ex: d.example || pendingAsk.sentence,
        cloze: clozeOf(d.example || pendingAsk.sentence, pendingAsk.selection, d.title),
        note: d.detail, tags: ['划词笔记']
      }], pendingAsk.src || '划词笔记');
      if (!added && !addedNote) { say('词条库里已经有了'); }
      else if (!added) { say('笔记已存，词条库里已经有了'); }
      else { say('已存为笔记，并加入词条库'); }
    } else {
      say(addedNote ? '已存为笔记' : '这条笔记已经存过了');
    }
    btn.disabled = true;
    btn.textContent = '已存';
    refreshArticle();
  });

  /* ---------------- 划选浮动按钮 ---------------- */
  var fab = document.createElement('button');
  fab.id = 'askFab';
  fab.type = 'button';
  fab.textContent = '问 AI';
  document.body.appendChild(fab);

  var pendingSel = null;   // {selection, sentence, src}
  var selTimer = null;

  function hideFab() {
    fab.classList.remove('show');
    pendingSel = null;
  }

  function containerText(el) {
    var clone = el.cloneNode(true);
    clone.querySelectorAll('.idx, .speak').forEach(function (n) { n.remove(); });
    return clone.textContent.replace(/\s+/g, ' ').trim();
  }

  /* 通读段落里定位选中部分所在的那一句 */
  function sentenceAround(paragraph, selection) {
    var parts = paragraph.match(/[^.!?]+[.!?]+["'”’)]*\s*|[^.!?]+$/g) || [paragraph];
    var needle = selection.toLowerCase().replace(/\s+/g, ' ');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].toLowerCase().replace(/\s+/g, ' ').indexOf(needle) >= 0) {
        return parts[i].trim();
      }
    }
    return paragraph.slice(0, 1500);
  }

  function currentSrc(el) {
    if (el.closest('#articleView') || el.closest('#artSes')) {
      var t = document.getElementById('avTitle');
      return t ? t.textContent.trim() : '';
    }
    return '';
  }

  function checkSelection() {
    var sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hideFab(); return; }
    var text = sel.toString().replace(/\s+/g, ' ').trim();
    if (!text || text.length > 500 || !/[A-Za-z]/.test(text)) { hideFab(); return; }
    var anchor = sel.anchorNode;
    var el = anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement);
    var area = el && el.closest ? el.closest(AREA_SEL) : null;
    if (!area || sheet.contains(area)) { hideFab(); return; }
    var full = containerText(area);
    var sentence = area.matches('.para p')
      ? sentenceAround(full, text)
      : full.slice(0, 1500);
    pendingSel = { selection: text, sentence: sentence || text, src: currentSrc(area) };

    var rect;
    try { rect = sel.getRangeAt(0).getBoundingClientRect(); } catch (e) { hideFab(); return; }
    if (!rect || (!rect.width && !rect.height)) { hideFab(); return; }
    fab.classList.add('show');   /* 按钮钉在右下角（CSS），不跟系统菜单抢位置 */
  }

  function scheduleCheck() {
    clearTimeout(selTimer);
    selTimer = setTimeout(checkSelection, 280);
  }
  document.addEventListener('selectionchange', scheduleCheck);
  document.addEventListener('mouseup', scheduleCheck);
  document.addEventListener('touchend', scheduleCheck, { passive: true });
  window.addEventListener('scroll', hideFab, true);
  window.addEventListener('resize', hideFab);

  fab.addEventListener('mousedown', function (e) { e.preventDefault(); });
  fab.addEventListener('click', function () {
    if (!pendingSel) { hideFab(); return; }
    var p = pendingSel;
    if (window.getSelection) window.getSelection().removeAllRanges();
    openAsk(p.selection, p.sentence, p.src);
  });

  /* 点击原文高亮看笔记（捕获阶段，免得触发句子行的掌握度切换） */
  document.addEventListener('click', function (e) {
    var mark = e.target && e.target.closest ? e.target.closest('mark.note-hl[data-note]') : null;
    if (!mark || sheet.contains(mark)) return;
    var note = notes.filter(function (n) { return n.id === mark.getAttribute('data-note'); })[0];
    if (!note) return;
    e.preventDefault();
    e.stopPropagation();
    openSaved(note);
  }, true);

  function addQaNote(qa, src) {
    var ok = addNote({
      kind: '句式', title: qa.title, ipa: '—',
      selection: qa.question, sentence: '',
      cn: qa.question, detail: qa.answer, example: qa.example || '', src: src || ''
    });
    renderNotes();
    return ok;
  }

  window.NOTES = {
    addQaNote: addQaNote,
    list: function () { return notes; },
    dump: function () { return notes; },
    merge: mergeNotes,
    render: renderNotes,
    highlightHtml: highlightHtml,
    removeByTerm: removeByTerm
  };

  renderNotes();
})();
