// The notebook: pan and zoom, pen input, tools, selection, text boxes, pages.
// Three layers: each page's own canvas (always there, slightly soft), one sharp canvas the size of the screen
// redrawn whenever movement stops, and a "wet" canvas for whatever is under the pen right now.
'use strict';
const Ed = (() => {
  const view = $('view'), stage = $('stage'), crisp = $('crisp'), wet = $('wet'), cx = crisp.getContext('2d'), wx = wet.getContext('2d');
  const selEl = $('sel'), selMenu = $('selmenu'), tbox = $('tbox'), BASE = 1.25, GAP = 28;
  let id = null, P = [], cam = { s: 1, x: 0, y: 0 }, cc = null, VW = 0, VH = 0, DPR = 1, H = 0, W = 0, vr = { left: 0, top: 0 };
  let pi = 0, over = 0; // the page she is on, and how far it is pulled sideways past its edge
  const side = () => T.flip !== 'down', sgn = () => T.flip === 'rtl' ? -1 : 1;
  let undo = [], redo = [], sel = null, act = null, txt = null, clip = null, lastPen = 0, hinted = false;
  const item = () => Store.S.items.get(id), key = () => [cam.s, cam.x, cam.y].map(v => v.toFixed(2)).join();
  const iPad = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // tool settings, remembered on this device
  const DEF = { tool: 'pen', pen: { k: 'b', c: '#2b1a22', w: 2.4 }, hl: { c: '#ffe14d', w: 18 }, eraser: { m: 'part', w: 22 }, shape: { g: 'line', c: '#b81f57', w: 2.4, fl: 0 }, text: { f: 'Tajawal', s: 22, c: '#2b1a22', b: 0, al: '' }, finger: null, flip: 'ltr' }; // flip: ltr as in GoodNotes, rtl as in an Arabic book, down one under another
  let T = DEF; try { const o = JSON.parse(localStorage.dafTools || '{}'); T = { ...DEF, ...o }; for (const k of ['pen', 'hl', 'eraser', 'shape', 'text']) T[k] = { ...DEF[k], ...o[k] }; } catch { }
  const saveT = () => { try { localStorage.dafTools = JSON.stringify(T); } catch { } };
  const fingerWrites = () => T.finger ?? !iPad, fingerOn = () => fingerWrites() && T.tool !== 'hand';
  const INKS = ['#2b1a22', '#1f3f8f', '#b81f57', '#2f7d4f', '#c9581b', '#7a4fa3', '#ffffff'], HLS = ['#ffe14d', '#ffb3cf', '#b4eca6', '#a8dcff', '#dcc0ff', '#ffcf94'];

  // layout and camera
  function layout() {
    let y = 0; W = Math.max(1, ...P.map(p => p.w));
    P.forEach((p, i) => { if (side()) { p.x = sgn() * i * (W + 60) - p.w / 2; p.y = 0; } else { p.x = -p.w / 2; p.y = y; y += p.h + GAP; } if (p.el) place(p); });
    H = side() ? Math.max(...P.map(p => p.h)) : y;
    more.style.cssText = side() ? 'display:none' : `left:0;top:${H + 10}px`;
  }
  const more = el('button', { id: 'more', dir: 'rtl', onclick: () => addPage(P.length - 1) }, '+ صفحة جديدة');
  const place = p => p.el.style.cssText = `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px;background:${p.pdf ? '#fff' : p.c}`;
  const fitS = () => side() ? Math.min((VW - (VW > 700 ? 48 : 12)) / (P[pi]?.w || W), (VH - 120) / (P[pi]?.h || H || 1), 1.75) : Math.min((VW - (VW > 700 ? 48 : 12)) / W, 1.75);
  const fixed = () => side() && cam.s <= fitS() * 1.03; // the whole page is on screen and stays still
  const homeX = p => p.w * cam.s <= VW ? VW / 2 - (p.x + p.w / 2) * cam.s : VW - (p.x + p.w) * cam.s - 24;
  function clamp() {
    const p = P[pi];
    if (side() && p) { // one page at a time
      cam.s = Math.max(fitS(), Math.min(10, cam.s)); const w = p.w * cam.s, h = p.h * cam.s;
      cam.x = w <= VW ? homeX(p) : Math.max(VW - (p.x + p.w) * cam.s - 24, Math.min(24 - p.x * cam.s, cam.x));
      cam.y = h + 28 <= VH ? (VH - h) / 2 - 6 : Math.max(VH - h - 66, Math.min(14, cam.y)); return;
    }
    cam.s = Math.max(Math.min(.25, fitS()), Math.min(10, cam.s));
    const hw = W / 2 * cam.s, m = 40; cam.x = hw * 2 + 2 * m <= VW ? VW / 2 : Math.max(VW - hw - m, Math.min(hw + m, cam.x));
    const hh = (H + 90) * cam.s; cam.y = hh < VH ? Math.min(20, Math.max(cam.y, 14)) : Math.max(VH - hh, Math.min(20, cam.y));
  }
  // follow the finger: past an edge the page gives a little, or the neighbouring page slides in
  function pull(x, y) {
    cam.x = x; cam.y = y; clamp(); const dx = x - cam.x, dy = y - cam.y; cam.y += Math.sign(dy) * Math.min(70, Math.abs(dy) * .3); over = 0;
    if (side()) { over = dx; const next = dx * sgn() < 0, end = next ? pi === P.length - 1 : !pi; cam.x += dx * (end ? next ? .6 : .25 : 1); if (end && next) more.textContent = canAdd() ? 'اتركي وتنضاف' : '+ صفحة جديدة'; }
    moved(false, 1);
  }
  const canAdd = () => Math.abs(over) > VW * .36 && (P[pi].pdf || P[pi].items?.length);
  function swipe(dx, dy, vx) {
    if (Math.abs(dx) < Math.abs(dy) * 1.3 || !(Math.abs(dx) > 60 || Math.abs(dx) > 25 && Math.abs(vx) > .45)) return;
    if (dx * sgn() > 0) return pi && slide(pi - 1);
    if (pi < P.length - 1) return slide(pi + 1);
    if (P[pi].pdf || P[pi].items?.length) { addPage(pi); toast('انضافت صفحة جديدة.', 1800); } else toast('هذي آخر صفحة. اكتبي فيها وبعدين اسحبي عشان تنضاف صفحة جديدة.', 3500);
  }
  const fit = () => { cam.s = fitS(); over = 0; moved(true); };
  function letGo(vx, slop = 0) { // finger lifted: turn the page, add one, or settle back
    const o = over; over = 0;
    if (side() && o) {
      const next = o * sgn() < 0, last = next && pi === P.length - 1; over = o; const add = last && canAdd(); over = 0; more.textContent = '+ صفحة جديدة';
      if (add) return addPage(pi), true;
      if (!last && (next || pi) && (Math.abs(slop * o > 0 ? o + slop : o) > VW * .18 || Math.abs(vx) > .3 && Math.abs(o) > 18 && vx * o > 0)) return slide(pi + (next ? 1 : -1)), true;
    }
    const { x, y } = cam; clamp(); const to = { x: cam.x, y: cam.y }; cam.x = x; cam.y = y;
    return Math.hypot(x - to.x, y - to.y) < 1 ? false : (ease(to), true);
  }
  let goal = null; const arrive = () => { if (!goal) return; const g = goal; goal = null; stopGlide(); cam.x = g.x; cam.y = g.y; moved(true); }; // a pen landing mid-turn finds the page already in place
  function ease(to) { const f = () => { cam.x += (to.x - cam.x) * .22; cam.y += (to.y - cam.y) * .22; if (Math.hypot(to.x - cam.x, to.y - cam.y) < .7) { cam.x = to.x; cam.y = to.y; glide = 0; goal = null; return moved(true); } moved(false, 1); glide = requestAnimationFrame(f); }; stopGlide(); goal = to; glide = requestAnimationFrame(f); }
  function slide(j) { j = Math.max(0, Math.min(P.length - 1, j)); if (!side() || Math.abs(j - pi) > 1) return go(j); commitText(); drop(); pi = j; const p = P[j], h = p.h * cam.s; ensure(); ease({ x: homeX(p), y: h + 28 <= VH ? Math.max(14, (VH - h) / 2) : 14 }); }
  let settleT, ensureAt = 0;
  function moved(now, free) {
    if (!free) clamp();
    stage.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.s})`;
    if (cc) { const k = cam.s / cc.s; crisp.style.transform = `translate(${cam.x - cc.x * k}px,${cam.y - cc.y * k}px) scale(${k})`; }
    overlay(); mark();
    const i = cur(); $('pgno').textContent = `${ar(i + 1)} من ${ar(P.length)}`; $('zoom').textContent = ar(Math.round(cam.s / fitS() * 100)) + '٪';
    if (performance.now() - ensureAt > 140) { ensureAt = performance.now(); ensure(); }
    clearTimeout(settleT); settleT = setTimeout(() => { ensure(); sharp(); remember(); }, now ? 0 : 90);
  }
  const remember = () => { try { localStorage['pg:' + id] = cur(); } catch { } };
  const seen = (p, m = 0) => p.y * cam.s + cam.y < VH + m && (p.y + p.h) * cam.s + cam.y > -m && p.x * cam.s + cam.x < VW + m && (p.x + p.w) * cam.s + cam.x > -m;
  const cur = () => { if (side()) return Math.min(pi, P.length - 1); const mid = (VH * .4 - cam.y) / cam.s, i = P.findIndex(p => p.y + p.h + GAP > mid); return i < 0 ? P.length - 1 : i; };
  const pageAt = (x, y) => { const a = (x - cam.x) / cam.s, b = (y - cam.y) / cam.s; return P.find(p => a >= p.x && a <= p.x + p.w && b >= p.y && b <= p.y + p.h); };
  const at = (p, x, y) => [(x - cam.x) / cam.s - p.x, (y - cam.y) / cam.s - p.y];
  function go(i, top) { pi = Math.max(0, Math.min(P.length - 1, i)); const p = P[pi]; stopGlide(); over = 0; if (side()) cam.x = homeX(p); cam.y = 14 - p.y * cam.s - (top || 0); moved(true); }
  function size() {
    const r = view.getBoundingClientRect(); vr = r; if (!r.width) return;
    const k = VW ? r.width / VW : 0, wasFit = VW && P.length && fixed(); stopGlide(); over = 0; VW = r.width; VH = r.height; DPR = Math.min(2, devicePixelRatio || 1);
    for (const c of [crisp, wet]) { c.width = Math.round(VW * DPR); c.height = Math.round(VH * DPR); }
    cc = null; if (wasFit) { cam.s = fitS(); moved(true); } else if (k && P.length) { cam.s *= k; cam.x *= k; cam.y *= k; moved(true); }
  }
  const viewRO = new ResizeObserver(size); viewRO.observe(view);

  // pages come and go as she scrolls
  const mk = m => ({ ...m, items: null, state: 0 });
  function ensure() {
    for (const p of P) {
      if (seen(p, VH * .8)) {
        if (!p.el) { p.el = el('div', { class: 'pg' }, p.base = el('canvas'), p.msg = el('p', { dir: 'rtl', hidden: true })); place(p); stage.append(p.el); if (p.state === 2) soft(p); }
        if (!p.state) load(p);
      } else if (p.el && !seen(p, VH * 3)) { p.base.width = 0; p.el.remove(); p.el = p.base = null; for (const k of ['pdfB', 'hi']) if (p[k]) { (p[k].c || p[k]).width = 0; p[k] = null; } }
    }
  }
  async function load(p) {
    p.state = 1; const wait = setTimeout(() => { if (p.msg) { p.msg.textContent = 'الصفحة قاعدة تنزل…'; p.msg.hidden = false; } }, 500);
    try {
      const r = await Store.getContent(p.id, p.u || 0); p.items = r?.d.items || []; if (r) p.u = r.u;
      await Ink.fontsReady(p.items); p.state = 2; clearTimeout(wait); if (p.msg) p.msg.hidden = true;
      if (p.el) soft(p); if (seen(p)) sharp();
    } catch {
      clearTimeout(wait); p.state = 3; if (p.msg) { p.msg.textContent = 'ما قدرت أنزل هالصفحة. تأكدي من النت.'; p.msg.hidden = false; }
      setTimeout(() => { if (p.state === 3) { p.state = 0; if (id && P.includes(p)) ensure(); } }, 6000);
    }
  }
  const dark = p => !p.pdf && Ink.isDark(p.c);
  const hid = p => sel?.live && sel.p === p ? sel.set : txt?.it && txt.p === p ? new Set([txt.it]) : null;
  function soft(p, skip = hid(p)) { // the page's own canvas
    if (!p.el || p.state !== 2) return;
    const w = Math.round(p.w * BASE), h = Math.round(p.h * BASE); if (p.base.width !== w || p.base.height !== h) { p.base.width = w; p.base.height = h; }
    const x = p.base.getContext('2d'); x.setTransform(BASE, 0, 0, BASE, 0, 0); back(x, p); Ink.drawItems(x, p.items, dark(p), () => { soft(p); sharp(); }, skip); ribbon(x, p);
  }
  function back(x, p, hi) {
    if (!p.pdf) return Ink.paper(x, p.t, p.w, p.h, p.c);
    x.fillStyle = '#fff'; x.fillRect(0, 0, p.w, p.h);
    if (p.pdfB) x.drawImage(p.pdfB, 0, 0, p.w, p.h);
    else if (!p.pdfW) { p.pdfW = 1; Ink.pdfDraw(p, 1.5).then(c => { p.pdfW = 0; p.pdfB = c; soft(p); sharp(); }, () => { p.pdfW = 0; if (p.msg) { p.msg.textContent = 'ملف هالصفحة مو موجود على هالجهاز.'; p.msg.hidden = false; } }); }
    if (hi && p.hi?.key === hi) x.drawImage(p.hi.c, p.hi.r[0], p.hi.r[1], p.hi.r[2] - p.hi.r[0], p.hi.r[3] - p.hi.r[1]);
  }
  const ribbon = (x, p) => { if (!p.bk) return; x.fillStyle = '#b81f57'; x.beginPath(); x.moveTo(26, 0); x.lineTo(58, 0); x.lineTo(58, 62); x.lineTo(42, 48); x.lineTo(26, 62); x.fill(); };
  let hiT;
  function sharp() { // the screen-sized canvas
    if (!id || !VW) return;
    cc = { ...cam }; crisp.style.transform = ''; cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, crisp.width, crisp.height);
    const a = DPR * cam.s, k = key(), hi = [];
    for (const p of P) if (seen(p) && p.state === 2) {
      cx.save(); cx.setTransform(a, 0, 0, a, DPR * (cam.x + p.x * cam.s), DPR * (cam.y + p.y * cam.s)); cx.beginPath(); cx.rect(0, 0, p.w, p.h); cx.clip();
      back(cx, p, k); Ink.drawItems(cx, p.items, dark(p), sharpSoon, hid(p)); ribbon(cx, p); cx.restore();
      if (p.pdf && a > 1.55 && p.hi?.key !== k) hi.push(p);
    }
    clearTimeout(hiT); if (hi.length) hiT = setTimeout(async () => {
      for (const p of hi) {
        if (key() !== k) return;
        const [x0, y0] = at(p, 0, 0), [x1, y1] = at(p, VW, VH), r = [Math.max(0, x0), Math.max(0, y0), Math.min(p.w, x1), Math.min(p.h, y1)]; if (r[2] <= r[0] || r[3] <= r[1]) continue;
        try { const c = await Ink.pdfDraw(p, a, r); if (key() !== k || !P.includes(p)) return; p.hi = { key: k, c, r }; if (!act) sharp(); else act.after = 1; } catch { }
      }
    }, 120);
  }
  let sT; const sharpSoon = () => { cancelAnimationFrame(sT); sT = requestAnimationFrame(sharp); };
  const onPage = (x, p) => { x.setTransform(DPR * cam.s, 0, 0, DPR * cam.s, DPR * (cam.x + p.x * cam.s), DPR * (cam.y + p.y * cam.s)); x.beginPath(); x.rect(0, 0, p.w, p.h); x.clip(); };
  const dry = () => { wx.setTransform(1, 0, 0, 1, 0, 0); wx.clearRect(0, 0, wet.width, wet.height); };
  let wT = 0; const wetSoon = f => { if (!wT) wT = requestAnimationFrame(() => { wT = 0; dry(); wx.save(); f(); wx.restore(); }); };
  const wetStop = () => { cancelAnimationFrame(wT); wT = 0; dry(); };

  // changes, undo, saving
  function commit(ch, quiet) { // ch: [{p, a, b}] items before and after
    for (const c of ch) { c.p.items = c.b; c.p.dirty = 1; }
    undo.push(ch.map(c => ({ id: c.p.id, a: c.a, b: c.b }))); if (undo.length > 150) undo.shift(); redo = [];
    if (!quiet) { ch.forEach(c => soft(c.p)); sharp(); }
    buttons(); saveSoon();
  }
  function step(from, to, k) {
    commitText(); drop(); const e = from.pop(); if (!e) return; to.push(e);
    let first; for (const c of e) { const p = P.find(q => q.id === c.id); if (!p || p.state !== 2) continue; p.items = c[k]; p.dirty = 1; soft(p); first ||= p; }
    if (first && !seen(first, -60)) go(P.indexOf(first)); else sharp();
    buttons(); saveSoon();
  }
  const doUndo = () => step(undo, redo, 'a'), doRedo = () => step(redo, undo, 'b');
  const buttons = () => { $('eUndo').disabled = !undo.length; $('eRedo').disabled = !redo.length; };
  let saveT_, saving = Promise.resolve();
  const saveSoon = () => { clearTimeout(saveT_); saveT_ = setTimeout(save, 900); };
  function save() {
    clearTimeout(saveT_); const me = id, D = P.filter(p => p.dirty); if (!D.length) return saving;
    D.forEach(p => p.dirty = 0);
    return saving = saving.then(async () => {
      const u = {}; for (const p of D) { p.u = Math.max(p.u || 0, await Store.putContent(p.id, { items: p.items }, p.u)); u[p.id] = p.u; }
      const it = Store.S.items.get(me); if (it && !it.gone) Store.put('items', { ...it, updated: Date.now(), pages: it.pages.map(m => u[m.id] ? { ...m, u: u[m.id] } : m) });
    }).catch(e => console.error(e));
  }
  addEventListener('visibilitychange', () => document.hidden && id && (commitText(), save()));
  addEventListener('pagehide', () => id && (commitText(), save()));
  Store.on(w => { // another device changed this notebook
    if (w !== 'items' || !id || act) return;
    const it = item(); if (!it || it.gone) return close();
    $('eTitle').textContent = it.title;
    if (it.pages.map(m => m.id).join() !== P.map(p => p.id).join()) rebuild();
    for (const m of it.pages) { const p = P.find(q => q.id === m.id); if (p && m.u > (p.u || 0) && !p.dirty && p.state === 2) { p.u = m.u; load(p); } }
  });

  // pointer input
  const ptr = new Map(); let pan = null, glide = 0, gest = null;
  const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; goal = null; };
  view.addEventListener('touchstart', e => { if (!e.target.closest('#tbox,button')) e.preventDefault(); }, { passive: false });
  view.addEventListener('touchmove', e => { if (!e.target.closest('#tarea')) e.preventDefault(); }, { passive: false });
  view.addEventListener('contextmenu', e => e.preventDefault());
  // Keeping the page still under a writing hand. Once the pen is in use, a resting palm must never move the page:
  // touches near the pen in time are ignored, and for a few seconds after it only a quick, clear swipe counts.
  let penAt = null, rest = null;
  const writing = () => T.finger === false && lastPen > 0 && T.tool !== 'hand';
  function intent(q, d, now, two) { // 1: a real gesture, 0: not yet, -1: a palm
    if (!writing()) return d >= (two ? 10 : 6) ? 1 : 0;
    const t = now - q.t0; if (q.t0 - lastPen < 1200) return t > 320 ? -1 : 0; if (q.t0 - lastPen > 3000) return d >= 14 && d / t > .07 ? 1 : 0;
    const by = penAt && Math.abs(q.x0 - penAt.x) < 330 && q.y0 - penAt.y > -60 && q.y0 - penAt.y < 420;
    return d >= (by ? 44 : 24) ? 1 : t > 320 ? -1 : 0;
  }
  view.addEventListener('pointerdown', e => {
    if (e.target.closest('#sel,#selmenu,#tbox,button')) return;
    closeMenu(); vr = view.getBoundingClientRect(); try { view.setPointerCapture(e.pointerId); } catch { }
    const x = e.clientX - vr.left, y = e.clientY - vr.top, now = performance.now(); arrive(); stopGlide();
    if (txt) { commitText(); if (T.tool === 'text') { gest = { dead: 1 }; ptr.set(e.pointerId, { x, y, off: 1 }); return; } }
    if (e.pointerType === 'pen') {
      lastPen = now; penAt = { x, y }; if (T.finger !== false) { T.finger = false; saveT(); tools(); } // the pen takes over from finger writing
      if (act && !act.pen) cancel();
      if (rest && ptr.size && Math.hypot(cam.x - rest.x, cam.y - rest.y) < 90 && Math.abs(cam.s / rest.s - 1) < .08) { over = 0; if (cam.x !== rest.x || cam.y !== rest.y || cam.s !== rest.s) { Object.assign(cam, rest); moved(true); } }
      pan = null; if (gest) gest.two = null; ptr.forEach(q => q.off = 1);
      const rub = e.buttons & 32 || e.button === 5 || e.buttons & 2;
      return T.tool === 'hand' && !rub ? startPan(e, x, y) : start(e, x, y, rub ? 'eraser' : T.tool);
    }
    if (e.pointerType === 'mouse') { if (e.button === 1 || T.tool === 'hand') return startPan(e, x, y); if (e.button === 0) start(e, x, y, T.tool); return; }
    if (e.isPrimary) { ptr.clear(); gest = null; pan = null; } if (!ptr.size) rest = { ...cam }; const off = act?.pen || now - lastPen < 500; ptr.set(e.pointerId, { x, y, x0: x, y0: y, t0: now, off }); if (off) return;
    const L = [...ptr.values()].filter(q => !q.off);
    if (L.length === 1) { gest = { n: 1, t: now, far: 0 }; if (fingerWrites() && T.tool !== 'hand') start(e, x, y, T.tool); else startPan(e, x, y); }
    else { if (act) cancel(); gest ||= { n: 1, t: now, far: 0 }; gest.n = L.length; pan = null; if (L.length === 2) { gest.two = gest.from = twin(L); gest.t2 = now; gest.on = gest.zoom = 0; gest.rx = cam.x; gest.ry = cam.y; gest.vx = 0; gest.s0 = cam.s; } }
  });
  const twin = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 });
  const startPan = (e, x, y) => { over = 0; pan = { cx: cam.x, cy: cam.y, rx: cam.x, ry: cam.y, id: e.pointerId, x, y, x0: x, y0: y, vx: 0, vy: 0, t: performance.now(), t0: performance.now(), type: e.pointerType }; };
  view.addEventListener('pointermove', e => {
    const x = e.clientX - vr.left, y = e.clientY - vr.top;
    if (e.pointerType === 'pen') { lastPen = performance.now(); penAt = { x, y }; } // hovering counts too
    if (act && act.id === e.pointerId) return act.move(e, x, y);
    const q = ptr.get(e.pointerId); if (q) { if (q.off) return; if (gest) gest.far = Math.max(gest.far, Math.hypot(x - q.x, y - q.y), gest.far); q.x = x; q.y = y; }
    if (gest?.two && !pan) {
      const L = [...ptr.values()].filter(v => !v.off); if (L.length < 2) return;
      const n = twin(L), o = gest.two;
      if (!gest.on) {
        const f = gest.from; gest.move = Math.max(gest.move || 0, Math.hypot(n.x - f.x, n.y - f.y) + Math.abs(n.d - f.d)); const go_ = intent({ x0: f.x, y0: f.y, t0: gest.t2 }, gest.move, performance.now(), 1); gest.two = n;
        if (go_ < 0) { L.forEach(v => v.off = 1); gest.two = null; } if (go_ < 1) return; gest.on = 1; gest.fx = fixed(); return;
      }
      if (!gest.zoom && Math.abs(n.d - gest.from.d) > 28) { gest.zoom = 1; o.d = n.d; } // two fingers moving together never change the size
      if (gest.fx && !gest.zoom) { gest.vx = gest.vx * .6 + (n.x - o.x) / 16 * .4; gest.two = gest.last = n; return; }
      const s = gest.zoom ? Math.max(.25, Math.min(10, cam.s * n.d / o.d)) : cam.s, k = s / cam.s; gest.rx = n.x - (o.x - gest.rx) * k; gest.ry = n.y - (o.y - gest.ry) * k; gest.vx = gest.vx * .6 + (n.x - o.x) / 16 * .4; cam.s = s; gest.two = n; pull(gest.rx, gest.ry);
    } else if (pan && pan.id === e.pointerId) {
      const now = performance.now(), dt = Math.max(1, now - pan.t), dx = x - pan.x, dy = y - pan.y; if (!pan.on) { const go_ = pan.type === 'touch' ? intent(pan, Math.hypot(x - pan.x0, y - pan.y0), now) : Math.hypot(x - pan.x0, y - pan.y0) >= 6 ? 1 : 0; if (go_ < 0) { if (q) q.off = 1; pan = null; } if (go_ < 1) return; pan.on = 1; pan.fx = fixed(); pan.slop = x - pan.x0; pan.x = x; pan.y = y; pan.t = now; pan.ax = side() && P[pi].w * cam.s <= VW ? Math.abs(x - pan.x0) > Math.abs(y - pan.y0) ? 'x' : 'y' : ''; return; }
      if (pan.fx) { pan.vx = pan.vx * .6 + dx / dt * .4; pan.x = x; pan.y = y; pan.t = now; return; }
      if (pan.ax !== 'y') { pan.rx += dx; pan.vx = pan.vx * .6 + dx / dt * .4; } if (pan.ax !== 'x') { pan.ry += dy; pan.vy = pan.vy * .6 + dy / dt * .4; } pan.x = x; pan.y = y; pan.t = now; pull(pan.rx, pan.ry); if (!side()) pan.rx = cam.x;
      if (!hinted && pan.type === 'touch' && !lastPen && T.finger == null && T.tool !== 'hand' && iPad) { hinted = true; toast('الإصبع يحرك الصفحة والقلم يكتب. تبين تكتبين بصبعج؟ اضغطي زر الإصبع فوق.', 5000); }
    }
  });
  const up = e => {
    const x = e.clientX - vr.left, y = e.clientY - vr.top;
    if (act && act.id === e.pointerId) { const a = act; if (a.pen) lastPen = performance.now(); if (e.type === 'pointercancel' && !a.keep) cancel(); else { a.move(e, x, y); act = null; a.end(x, y); if (a.after) sharp(); } }
    if (pan && pan.id === e.pointerId) {
      const p = pan; pan = null;
      if (!p.on) { if (performance.now() - p.t0 < 350 && !(writing() && p.type === 'touch' && p.t0 - lastPen < 1500)) tap(x, y); }
      else if (p.fx) swipe(x - p.x0, y - p.y0, performance.now() - p.t < 80 ? p.vx : 0);
      else if (letGo(performance.now() - p.t < 80 ? p.vx : 0, p.slop)) { }
      else if (performance.now() - p.t < 60 && Math.hypot(p.vx, p.vy) > .15) { let { vx, vy } = p, last = performance.now(); const f = n => { const d = Math.min(40, n - last); last = n; cam.x += vx * d; cam.y += vy * d; const q = Math.pow(.9965, d); vx *= q; vy *= q; const y0 = cam.y; moved(); if (Math.hypot(vx, vy) > .03 && Math.abs(cam.y - y0) < 1) glide = requestAnimationFrame(f); }; glide = requestAnimationFrame(f); }
    }
    if (ptr.delete(e.pointerId) && !ptr.size) {
      if (gest?.n > 1 && performance.now() - lastPen > 1500 && !gest.on && (gest.move || 0) < 10 && performance.now() - gest.t < 320) gest.n === 2 ? doUndo() : doRedo();
      gest = null;
    } else if (gest?.two && [...ptr.values()].filter(v => !v.off).length < 2) { const g = gest; g.two = null; if (g.on) { if (g.fx && !g.zoom) { if (g.last) swipe(g.last.x - g.from.x, g.last.y - g.from.y, g.vx); } else if (side() && cam.s < fitS() * 1.08) fit(); else { if (Math.abs(cam.s / g.s0 - 1) > .12) over = 0; letGo(g.vx); } } }
  };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  let whX = 0, whT = 0, whL = 0;
  view.addEventListener('wheel', e => {
    e.preventDefault(); arrive(); stopGlide();
    if (e.ctrlKey || e.metaKey) { const x = e.clientX - vr.left, y = e.clientY - vr.top, s = Math.max(.25, Math.min(10, cam.s * Math.exp(-e.deltaY * .01))), k = s / cam.s; cam.x = x - (x - cam.x) * k; cam.y = y - (y - cam.y) * k; cam.s = s; }
    else if (side() && Math.abs(e.deltaX) > Math.abs(e.deltaY) && P[pi].w * cam.s <= VW) { const now = performance.now(); if (now - whT > 300) whX = 0; whT = now; whX += e.deltaX; if (Math.abs(whX) > 60 && now - whL > 500) { whL = now; slide(pi + Math.sign(whX) * sgn()); whX = 0; } return; }
    else { cam.x -= e.deltaX; cam.y -= e.deltaY; }
    moved();
  }, { passive: false });
  function cancel() { const a = act; act = null; clearTimeout(a?.hold); a?.undo?.(); wetStop(); }

  // what each tool does between pen down and pen up
  function start(e, x, y, tool) {
    const p = pageAt(x, y), base = { id: e.pointerId, pen: e.pointerType === 'pen' }; if (sel) drop();
    if (!p || p.state !== 2) return;
    if (tool === 'pen' || tool === 'hl') ink(e, x, y, p, base, tool);
    else if (tool === 'eraser') rub(x, y, base);
    else if (tool === 'shape') {
      const o = at(p, x, y), t = T.shape; let it = null;
      act = { ...base, move: (_, mx, my) => { let [c, d] = at(p, mx, my); if (Math.hypot(c - o[0], d - o[1]) < 4) return; if (t.g === 'line' || t.g === 'arrow') { const a = Math.atan2(d - o[1], c - o[0]), q = Math.round(a / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(c - o[0], d - o[1]); if (Math.abs(a - q) < .06) { c = o[0] + l * Math.cos(q); d = o[1] + l * Math.sin(q); } } it = { t: 's', sh: 1, k: 'b', c: t.c, w: t.w, fl: t.fl && !/line|arrow/.test(t.g) ? 1 : 0, p: Ink.shape(t.g, ...o, c, d).flat().map(Ink.r2) }; wetSoon(() => { onPage(wx, p); Ink.drawItem(wx, it, dark(p)); }); }, end: () => { wetStop(); if (it) commit([{ p, a: p.items, b: [...p.items, { ...it, id: uid('s') }] }]); } };
    } else if (tool === 'lasso') {
      const poly = [at(p, x, y)];
      act = {
        ...base, move: (_, mx, my) => { poly.push(at(p, mx, my)); wetSoon(() => { onPage(wx, p); wx.strokeStyle = '#b81f57'; wx.lineWidth = 2 / cam.s; wx.setLineDash([7 / cam.s, 5 / cam.s]); wx.fillStyle = '#b81f5714'; wx.beginPath(); poly.forEach(q => wx.lineTo(...q)); wx.closePath(); wx.fill(); wx.stroke(); }); },
        end: () => { wetStop(); const xs = poly.map(q => q[0]), ys = poly.map(q => q[1]), small = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * cam.s < 12; const L = small ? [p.items.findLast(i => Ink.near(i, ...poly[0], 10 / cam.s))].filter(Boolean) : p.items.filter(i => Ink.inside(i, poly)); if (L.length) pick(p, L); }
      };
    } else if (tool === 'text') { const q = at(p, x, y), hit = p.items.findLast(i => (i.t === 't' || i.t === 'r') && Ink.near(i, ...q, 6)); let drag = 0, ox = 0, oy = 0; act = { ...base, move: (_, mx, my) => { if (!hit) return; const n = at(p, mx, my); if (!drag && Math.hypot(n[0] - q[0], n[1] - q[1]) * cam.s > 8) { drag = 1; editText(p, hit, null, 1); ox = txt.x; oy = txt.y; } if (drag) { keepIn(ox + n[0] - q[0], oy + n[1] - q[1]); overlay(); } }, end: (mx, my) => { if (!drag) editText(p, hit, at(p, mx, my)); } }; }
  }
  function ink(e, x, y, p, base, tool) {
    const t = T[tool], k = tool === 'hl' ? 'h' : t.k, w = Ink.r2(t.w * (k === 'f' ? 1.5 : k === 'p' ? 1.35 : 1)), n = Ink.stride(k), pts = [], c = t.c; let last, sx = x, sy = y, pr = .5, held = null, lt = performance.now();
    wet.style.mixBlendMode = k === 'h' && !dark(p) ? 'multiply' : '';
    const add = (ev, force) => {
      const [a, b] = at(p, ev.clientX - vr.left, ev.clientY - vr.top), now = ev.timeStamp || performance.now();
      if (!last) last = [a, b]; const d = Math.hypot(a - last[0], b - last[1]); if (pts.length && d < .7 / Math.max(1, cam.s) && !force) return;
      const q = pts.length && !force ? [last[0] + (a - last[0]) * .72, last[1] + (b - last[1]) * .72] : [a, b];
      const want = ev.pointerType === 'pen' && ev.pressure ? ev.pressure : Math.max(.22, Math.min(.72, .72 - d / Math.max(4, now - lt) * .22)); pr += (want - pr) * (pts.length ? .4 : 1); lt = now;
      pts.push([Ink.r2(q[0]), Ink.r2(q[1]), Ink.r2(pr)]); last = q;
    };
    const make = () => held ? { t: 's', sh: 1, k: k === 'h' ? 'h' : 'b', c, w: k === 'h' ? w : Ink.r2(t.w), p: held.flat().map(Ink.r2) } : { t: 's', k, c, w, p: pts.flatMap(q => q.slice(0, n)) };
    const paint = () => wetSoon(() => { onPage(wx, p); Ink.drawItem(wx, make(), dark(p)); });
    const arm = () => { clearTimeout(act.hold); if (T.pen.hold) act.hold = setTimeout(() => { if (!act || held) return; const g = Ink.guess(pts); if (g) { held = g; paint(); try { navigator.vibrate?.(8); } catch { } } }, 520); };
    act = {
      ...base, keep: 1, undo: () => { }, move: (ev, mx, my) => {
        if (held) { if (held.length === 2 && Math.hypot(mx - sx, my - sy) > 8) { held = [held[0], at(p, mx, my)]; paint(); } return; }
        const L = ev.getCoalescedEvents?.(); (L?.length ? L : [ev]).forEach(v => add(v)); if (Math.hypot(mx - sx, my - sy) > 5) { sx = mx; sy = my; arm(); } paint();
      }, end: () => {
        clearTimeout(act?.hold); const it = { ...make(), id: uid('s') }; wetStop(); wet.style.mixBlendMode = '';
        const b = [...p.items, it];
        if (k === 'h') return commit([{ p, a: p.items, b }]);
        cx.save(); onPage(cx, p); Ink.drawItem(cx, it, dark(p)); cx.restore(); // only the new stroke is drawn
        if (p.el) { const q = p.base.getContext('2d'); q.setTransform(BASE, 0, 0, BASE, 0, 0); Ink.drawItem(q, it, dark(p)); }
        commit([{ p, a: p.items, b }], 1);
      }
    };
    const endOf = act.end, h = act; act.end = () => { clearTimeout(h.hold); endOf(); };
    add(e, 1); arm(); paint();
  }
  function rub(x, y, base) {
    const before = new Map(); let lx = x, ly = y, r = T.eraser.w / 2;
    const one = (mx, my) => {
      const p = pageAt(mx, my); if (!p || p.state !== 2) return; const q = at(p, mx, my), rr = r / cam.s; let hit = 0;
      const b = p.items.flatMap(i => i.t !== 's' || !Ink.near(i, ...q, rr) ? i : (hit = 1, T.eraser.m === 'all' ? [] : Ink.cut(i, ...q, rr)));
      if (hit) { if (!before.has(p)) before.set(p, p.items); p.items = b; }
    };
    const ring = () => wetSoon(() => { wx.setTransform(DPR, 0, 0, DPR, 0, 0); wx.beginPath(); wx.arc(lx, ly, r, 0, 7); wx.fillStyle = '#ffffff66'; wx.fill(); wx.strokeStyle = '#43142b99'; wx.lineWidth = 1.2; wx.stroke(); });
    act = {
      ...base, undo: () => { before.forEach((a, p) => p.items = a); sharp(); },
      move: (_, mx, my) => { const n = Math.max(1, Math.ceil(Math.hypot(mx - lx, my - ly) / Math.max(3, r * .6))), s = before.size, was = [...before.keys()].map(p => p.items); for (let i = 1; i <= n; i++) one(lx + (mx - lx) * i / n, ly + (my - ly) * i / n); lx = mx; ly = my; if (before.size !== s || [...before.keys()].some((p, i) => p.items !== was[i])) sharpSoon(); ring(); },
      end: () => { wetStop(); if (before.size) commit([...before].map(([p, a]) => ({ p, a, b: p.items }))); }
    };
    one(x, y); if (before.size) sharpSoon(); ring();
  }

  // links inside a PDF planner
  async function tap(x, y) {
    const p = pageAt(x, y); if (!p?.pdf) return;
    try {
      if (!p.links) {
        const d = await Ink.pdf(p.pdf.b), g = await d.getPage(p.pdf.n + 1), v = g.getViewport({ scale: p.w / g.getViewport({ scale: 1 }).width });
        p.links = (await g.getAnnotations()).filter(a => a.subtype === 'Link' && (a.dest || a.url)).map(a => { const r = v.convertToViewportRectangle(a.rect); return { r: [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])], dest: a.dest, url: a.url }; });
      }
      const [a, b] = at(p, x, y), l = p.links.find(k => a >= k.r[0] && a <= k.r[2] && b >= k.r[1] && b <= k.r[3]); if (!l) return;
      if (l.url) { if (/^https:\/\//.test(l.url)) el('a', { href: l.url, target: '_blank', rel: 'noopener' }).click(); return; }
      const d = await Ink.pdf(p.pdf.b), dest = typeof l.dest === 'string' ? await d.getDestination(l.dest) : l.dest; if (!dest) return;
      const n = typeof dest[0] === 'object' ? await d.getPageIndex(dest[0]) : dest[0], i = P.findIndex(q => q.pdf?.b === p.pdf.b && q.pdf.n === n); if (i >= 0) go(i);
    } catch { }
  }

  // selection
  function pick(p, L) { sel = { p, set: new Set(L), f: { dx: 0, dy: 0, k: 1, a: 0 } }; const b = Ink.boxOf(L); sel.b = b; sel.f.ox = b[0]; sel.f.oy = b[1]; selUI(); }
  function drop() { if (!sel) return; const live = sel.live; sel = null; selEl.hidden = selMenu.hidden = true; if (live) { wetStop(); sharp(); } }
  function selUI() {
    const L = [...sel.set], t = L.length === 1 && /^[tr]$/.test(L[0].t), anyT = L.some(i => /^[tr]$/.test(i.t)), H_ = (c, f) => { const i = el('i', { class: c }); i.onpointerdown = e => dragSel(e, f); return i; };
    selEl.replaceChildren(...[H_('sz', 'size'), !anyT && H_('ro', 'turn'), t && H_('wi', 'width')].filter(Boolean));
    const B = (s, f) => el('button', { onclick: f }, s);
    selMenu.replaceChildren(...[t && B('تعديل', () => { const [i] = sel.set, p = sel.p; drop(); setTool('text'); editText(p, i); }), B('نسخ', () => { clip = L; toast('انتسخ. الصقيه من شريط أداة التحديد.'); opts(); }), B('تكرار', () => paste(L, 18)), L.some(i => i.t !== 'i') && B('اللون', e => menu(e.target, colorPad(INKS, null, c => { const n = new Map(L.map(i => [i, i.t === 'i' ? i : { ...i, c }])); swap(n); closeMenu(); }))), L.some(i => i.t === 'i') && B('للخلف', () => { const p = sel.p; commit([{ p, a: p.items, b: [...L, ...p.items.filter(i => !sel.set.has(i))] }]); }), B('مسح', delSel)].filter(Boolean));
    selEl.hidden = selMenu.hidden = false; overlay();
  }
  const swap = n => { const p = sel.p; commit([{ p, a: p.items, b: p.items.map(i => n.get(i) || i) }]); pick(p, [...n.values()]); };
  function delSel() { const { p, set } = sel; drop(); commit([{ p, a: p.items, b: p.items.filter(i => !set.has(i)) }]); }
  function paste(L, off = 0) {
    const p = off && sel ? sel.p : P[cur()]; if (!p || p.state !== 2) return; const b = Ink.boxOf(L); let dx = off, dy = off;
    if (!off) { const [mx, my] = at(p, VW / 2, VH / 2); dx = mx - (b[0] + b[2]) / 2; dy = Math.max(0, Math.min(p.h, my)) - (b[1] + b[3]) / 2; }
    const n = L.map(i => ({ ...Ink.move(i, { dx, dy, k: 1, ox: 0, oy: 0 }), id: uid('s') })); drop(); commit([{ p, a: p.items, b: [...p.items, ...n] }]); setTool('lasso'); pick(p, n);
  }
  function overlay() {
    if (sel) {
      const { p, b, f } = sel, s = cam.s, x0 = (p.x + f.ox + f.dx + (b[0] - f.ox) * f.k) * s + cam.x, y0 = (p.y + f.oy + f.dy + (b[1] - f.oy) * f.k) * s + cam.y, w = (b[2] - b[0]) * f.k * s, h = (b[3] - b[1]) * f.k * s;
      selEl.style.cssText = `left:${x0 - 6}px;top:${y0 - 6}px;width:${w + 12}px;height:${h + 12}px;transform:rotate(${f.a}rad)`;
      const mw = selMenu.offsetWidth, top = y0 - 118 > 0 ? y0 - 112 : y0 + h + 34; selMenu.style.left = Math.max(6, Math.min(VW - mw - 6, x0 + w / 2 - mw / 2)) + 'px'; selMenu.style.top = Math.max(6, Math.min(VH - 56, top)) + 'px';
    }
    if (txt) tbox.style.setProperty('--k', cam.s * txt.z);
    if (txt) tbox.style.transform = `translate(${(txt.p.x + txt.x) * cam.s + cam.x}px,${(txt.p.y + txt.y) * cam.s + cam.y}px) scale(${cam.s * txt.z})`;
  }
  selEl.onpointerdown = e => { if (e.target === selEl) dragSel(e, 'move'); };
  function dragSel(e, how) {
    e.stopPropagation(); e.preventDefault(); if (e.pointerType === 'touch' && performance.now() - lastPen < 400) return; if (e.pointerType === 'pen') lastPen = performance.now();
    const t = e.currentTarget, { p, b } = sel; vr = view.getBoundingClientRect(); try { t.setPointerCapture(e.pointerId); } catch { }
    const o = at(p, e.clientX - vr.left, e.clientY - vr.top), f = sel.f, mid = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; let txtIt = [...sel.set][0], did = 0;
    if (how === 'turn') { f.ox = mid[0]; f.oy = mid[1]; } sel.live = 1; selMenu.hidden = true; sharp();
    const paint = () => wetSoon(() => { if (!sel) return; onPage2(p); wx.translate(f.ox + f.dx, f.oy + f.dy); wx.rotate(f.a); wx.scale(f.k, f.k); wx.translate(-f.ox, -f.oy); Ink.drawItems(wx, how === 'width' ? [txtIt] : [...sel.set], dark(p)); });
    paint();
    t.onpointermove = v => {
      const q = at(p, v.clientX - vr.left, v.clientY - vr.top); did = 1;
      if (how === 'move') { f.dx = q[0] - o[0]; f.dy = q[1] - o[1]; }
      if (how === 'size') { const w = b[2] - b[0], h = b[3] - b[1]; f.k = Math.max(.08, ((q[0] - b[0]) * w + (q[1] - b[1]) * h) / (w * w + h * h)); }
      if (how === 'turn') { let a = Math.atan2(q[1] - mid[1], q[0] - mid[0]) + Math.PI / 2; const s = Math.round(a / (Math.PI / 4)) * Math.PI / 4; f.a = Math.abs(a - s) < .07 ? s : a; }
      if (how === 'width') { const i = [...sel.set][0], w = Math.max(i.s * 2, i.x + i.w - q[0]); txtIt = { ...i, x: Ink.r2(i.x + i.w - w), w: Ink.r2(w) }; sel.b = Ink.box(txtIt); f.ox = sel.b[0]; f.oy = sel.b[1]; }
      overlay(); paint();
    };
    t.onpointerup = t.onpointercancel = () => {
      t.onpointermove = t.onpointerup = t.onpointercancel = null; if (!sel) return; sel.live = 0; wetStop();
      const old = [...sel.set]; if (!did) { sharp(); selUI(); return; }
      let n = how === 'width' ? [txtIt] : old.map(i => Ink.move(i, f)), to = p;
      const m = Ink.boxOf(n), c = pageAt((p.x + (m[0] + m[2]) / 2) * cam.s + cam.x, (p.y + (m[1] + m[3]) / 2) * cam.s + cam.y);
      if (c && c !== p && c.state === 2) { to = c; n = n.map(i => Ink.move(i, { dx: p.x - c.x, dy: p.y - c.y, k: 1, ox: 0, oy: 0 })); commit([{ p, a: p.items, b: p.items.filter(i => !old.includes(i)) }, { p: c, a: c.items, b: [...c.items, ...n] }]); }
      else commit([{ p, a: p.items, b: p.items.map(i => { const j = old.indexOf(i); return j < 0 ? i : n[j]; }) }]);
      pick(to, n);
    };
  }
  const onPage2 = p => wx.setTransform(DPR * cam.s, 0, 0, DPR * cam.s, DPR * (cam.x + p.x * cam.s), DPR * (cam.y + p.y * cam.s));

  // typing on the page: starts where she taps, across the page and on its lines; formatting as in Pages
  const esc = v => v.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  let tr = null; // the last selection inside the text being typed
  document.addEventListener('selectionchange', () => { const g = getSelection(); if (txt && g.rangeCount && txt.a.contains(g.anchorNode)) tr = g.getRangeAt(0).cloneRange(); });
  const offs = new Map(); // where the first baseline falls in a 34px ruled line, per font
  const baseOff = () => { const t = T.text, k = [t.f, t.s, t.b].join(); if (!offs.has(k)) { const o = Ink.rlay({ t: 'r', v: '<div>أ</div>', w: 300, f: t.f, s: t.s, c: '#000', b: t.b, lh: 1 }).ops.find(o => o[0] === 't'); offs.set(k, o ? o[2] : 24); } return offs.get(k); };
  const RULE0 = 104, RULE = 34; // ruled paper: first line and spacing, as Ink.paper draws them
  const onLine = (y, round) => { const off = baseOff(), k = Math.max(0, round ? Math.round((y + off + 3 - RULE0) / RULE) : Math.ceil((y - RULE0) / RULE)); return Ink.r2(RULE0 + RULE * k - 3 - off); };
  function editText(p, it, q, quiet) {
    commitText(); drop();
    if (it) Object.assign(T.text, { f: it.f, s: it.s, c: it.c, b: it.b ? 1 : 0, al: it.al || '' });
    const t = T.text, lh = it ? it.lh || 0 : !p.pdf && p.t === 'ruled' ? 1 : 0, z = it?.z || 1, w = it ? it.w : Ink.r2(p.w - 80);
    txt = { p, it, w, z, lh, x: it ? it.x : 40, y: it ? it.y : lh ? onLine(q[1]) : Ink.r2(q[1] - t.s * .9) };
    const a = txt.a = el('div', { id: 'tarea', class: 'rt' + (lh ? ' ruled' : ''), contentEditable: 'true', spellcheck: false, dir: it?.d || 'rtl', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'الكتابة على الصفحة' });
    a.innerHTML = !it ? '<div><br></div>' : it.t === 'r' ? Ink.rclean(it.v) : it.v.split('\n').map(l => `<div>${esc(l) || '<br>'}</div>`).join('');
    a.oninput = () => { const m = /[A-Za-z\u0590-\u08ff\ufb1d-\ufefc]/.exec(a.textContent); a.dir = m && !Ink.isAr(m[0]) ? 'ltr' : 'rtl'; };
    a.onpaste = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); };
    a.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); commitText(); } };
    a.onpointerdown = e => { const l = e.target.closest?.('ul.chk>li'); if (!l) return; const b = l.getBoundingClientRect(), rtl = getComputedStyle(l).direction === 'rtl', d = (rtl ? b.right - e.clientX : e.clientX - b.left) / (cam.s * z); if (d < parseFloat(getComputedStyle(l).fontSize) * 1.2) { e.preventDefault(); l.classList.toggle('done'); } };
    const grip = (cls, label, f) => { const g = el('i', { class: cls, title: label, 'aria-label': label }); if (cls === 'mv') g.append(icon('hand', 22)); g.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); try { g.setPointerCapture(e.pointerId); } catch { } const s0 = { cx: e.clientX, cy: e.clientY, x: txt.x, y: txt.y, w: txt.w }; g.onpointermove = v => { if (!txt) return; f((v.clientX - s0.cx) / cam.s, (v.clientY - s0.cy) / cam.s, s0); overlay(); }; g.onpointerup = g.onpointercancel = () => { g.onpointermove = g.onpointerup = g.onpointercancel = null; }; }; return g; };
    tbox.replaceChildren(grip('mv', 'حركي الكتابة', (dx, dy, s0) => keepIn(s0.x + dx, s0.y + dy)),
      grip('wl', 'عرض الكتابة', (dx, _, s0) => { const r = s0.x + s0.w, l = Math.max(0, Math.min(r - 60, s0.x + dx)); txt.x = Ink.r2(l); txt.w = Ink.r2(r - l); tbox.style.width = txt.w / z + 'px'; }),
      grip('wr', 'عرض الكتابة', (dx, _, s0) => { txt.w = Ink.r2(Math.max(60, Math.min(p.w - txt.x, s0.w + dx))); tbox.style.width = txt.w / z + 'px'; }), a);
    tbox.hidden = false; tr = null; styleText(); tools();
    try { document.execCommand('styleWithCSS', false, true); document.execCommand('defaultParagraphSeparator', false, 'div'); } catch { }
    if (it) { soft(p); sharp(); }
    const sy = (p.y + txt.y) * cam.s + cam.y; if (quiet) return overlay(); if ((iPad || innerWidth < 900) && sy > VH * .4) { cam.y -= sy - VH * .25; txt.up = 1; moved(false, 1); }
    overlay(); a.focus({ preventScroll: true }); const g = getSelection(), rg = document.createRange(); rg.selectNodeContents(a); rg.collapse(false); g.removeAllRanges(); g.addRange(rg);
  }
  const keepIn = (x, y) => { txt.x = Ink.r2(Math.max(0, Math.min(txt.p.w - txt.w, x))); y = Math.max(0, Math.min(txt.p.h - txt.a.offsetHeight * txt.z - 4, y)); txt.y = txt.lh ? onLine(y, 1) : Ink.r2(y); }; // on its page, and on the lines
  function styleText() { if (!txt) return; txt.a.style.cssText = Ink.rcss(T.text); tbox.style.width = txt.w / txt.z + 'px'; if (txt.lh) keepIn(txt.x, txt.y); overlay(); }
  function commitText() {
    if (!txt) return; const { p, it, x, y, w, z, lh, a, up } = txt, t = T.text, v = Ink.rclean(a.innerHTML), empty = !a.textContent.trim() && !a.querySelector('li'), d = a.dir;
    txt = null; tr = null; a.blur(); tbox.hidden = true; tbox.replaceChildren(); scrollTo(0, 0); if (up) letGo(0);
    const n = !empty && { t: 'r', id: it?.id || uid('t'), x: Ink.r2(x), y: Ink.r2(y), w: Ink.r2(w), z, lh, d, f: t.f, s: t.s, c: t.c, b: t.b ? 1 : 0, al: t.al || '', v };
    if (!n && !it) return opts();
    if (n && it?.t === 'r' && ['x', 'y', 'w', 'z', 'lh', 'd', 'f', 's', 'c', 'b', 'al', 'v'].every(k => (it[k] ?? '') === (n[k] ?? ''))) { soft(p); sharp(); return opts(); }
    const b = it ? p.items.flatMap(i => i === it ? n || [] : i) : [...p.items, n]; commit([{ p, a: p.items, b }]); opts(); if (n) Ink.fontsReady([n]).then(() => { soft(p); sharp(); });
  }
  const back_ = () => { if (!txt) return false; txt.a.focus({ preventScroll: true }); if (tr && txt.a.contains(tr.startContainer)) { const g = getSelection(); g.removeAllRanges(); g.addRange(tr); } return true; };
  const picked = () => txt && tr && !tr.collapsed && txt.a.contains(tr.commonAncestorContainer); // something selected inside the text, or the whole text
  const fmt = (c, v) => { if (!back_()) return toast('اضغطي على الصفحة وابدي اكتبي أول.'); document.execCommand(c, false, v); txt.a.oninput(); };
  function sizeBy(d) {
    if (!picked()) { T.text.s = Math.max(10, Math.min(120, T.text.s + d)); saveT(); styleText(); return opts(); }
    const n = tr.startContainer, cur = parseFloat(getComputedStyle(n.nodeType === 1 ? n : n.parentElement).fontSize) || T.text.s, px = Math.max(10, Math.min(120, Math.round(cur + d)));
    fmt('fontSize', 7); txt.a.querySelectorAll('font[size="7"],span').forEach(e => { if (e.getAttribute('size') === '7' || /xxx-large/.test(e.style.fontSize)) { e.removeAttribute('size'); e.style.fontSize = px + 'px'; } });
  }
  function checklist() { if (!back_()) return toast('اضغطي على الصفحة وابدي اكتبي أول.'); document.execCommand('insertUnorderedList'); const g = getSelection().anchorNode, l = (g?.nodeType === 1 ? g : g?.parentElement)?.closest('ul'); if (l && txt.a.contains(l)) l.classList.toggle('chk', true); }

  // pictures and stickers
  async function addPic(b, w, h, max) {
    const p = P[cur()]; if (!p || p.state !== 2) return; const k = Math.min(1, max / Math.max(w, h)); w = Ink.r2(w * k); h = Ink.r2(h * k);
    const [mx, my] = at(p, VW / 2, VH / 2), it = { t: 'i', id: uid('i'), b, w, h, x: Ink.r2(Math.max(0, Math.min(p.w - w, mx - w / 2))), y: Ink.r2(Math.max(0, Math.min(p.h - h, my - h / 2))) };
    commitText(); drop(); Ink.img(b); commit([{ p, a: p.items, b: [...p.items, it] }]); setTool('lasso'); pick(p, [it]);
  }
  async function putPics(F) { for (const f of F) try { const s = await Ink.shrink(f); await addPic(await Store.addBlob(s.blob), s.w, s.h, 420); } catch { toast(`ما قدرت أفتح «${f.name}» كصورة.`); } }
  function stickers(btn) {
    const L = [...Store.S.stickers.values()].filter(s => !s.gone).sort((a, b) => b.u - a.u), g = el('div', { id: 'stk' });
    g.append(...L.map(s => { const m = el('img', { alt: 'ستيكر', loading: 'lazy' }), b = el('button', { onclick: () => { closeMenu(); addPic(s.b, s.w, s.h, 170); } }, m); Store.blobURL(s.b).then(u => m.src = u, () => { }); let t; b.onpointerdown = () => t = setTimeout(async () => { closeMenu(); if (await ask('تشيلين الستيكر؟', 'ينشال من القائمة بس، والصفحات اللي حطيتيه فيها ما تتغير.', 'شيليه')) Store.put('stickers', { id: s.id, gone: 1 }); }, 650); b.onpointerup = b.onpointerleave = () => clearTimeout(t); return b; }));
    menu(btn, el('div', {}, L.length ? g : el('p', { style: 'padding:10px 14px;margin:0;max-width:290px' }, 'حطي ستيكراتج هني مرة وحدة، وتلقينها بكل الدفاتر. صور PNG بخلفية شفافة تطلع أحلى.'),
      el('button', { class: 'main', style: 'width:100%', onclick: async () => { closeMenu(); const F = await pickFiles('image/*', true); let n = 0; for (const f of F) try { const s = await Ink.shrink(f, 900); Store.put('stickers', { id: uid('k'), b: await Store.addBlob(s.blob), w: s.w, h: s.h }); n++; } catch { } if (F.length) { toast(n ? n === 1 ? 'انضاف الستيكر.' : `انضافت الستيكرات (${ar(n)}).` : 'ما قدرت أفتح هالصور.'); stickers(btn); } } }, icon('plus'), 'أضيفي ستيكرات')));
  }

  // toolbars
  const TOOLS = [['pen', 'قلم'], ['hl', 'هايلايتر'], ['eraser', 'ممحاة'], ['lasso', 'تحديد'], ['shape', 'أشكال'], ['text', 'نص'], ['image', 'صورة'], ['sticker', 'ستيكرات'], ['hand', 'تحريك وفتح الروابط']];
  function setTool(t) { if (t !== 'text') commitText(); if (t !== 'lasso') drop(); T.tool = t; saveT(); tools(); }
  function tools() {
    $('tools').replaceChildren(...TOOLS.map(([k, n]) => el('button', { class: 'ic' + (T.tool === k ? ' on' : ''), title: n, 'aria-label': n, 'aria-pressed': T.tool === k, onclick: async e => { const b = e.currentTarget; if (k === 'image') return putPics(await pickFiles('image/*', true)); if (k === 'sticker') return stickers(b); setTool(k); } }, icon(k))), el('span', { class: 'gap' }),
      el('button', { class: 'ic' + (fingerOn() ? ' on' : ''), title: 'الكتابة بالإصبع', 'aria-label': 'الكتابة بالإصبع', 'aria-pressed': fingerOn(), onclick: () => { const on = !fingerOn(); T.finger = on; if (on && T.tool === 'hand') T.tool = 'pen'; saveT(); tools(); toast(on ? 'الحين صبعج يكتب. حركي الصفحة بصبعين.' : 'الحين القلم بس يكتب، والإصبع يحرك الصفحة.'); } }, icon('finger')));
    opts();
  }
  const keep = b => { b.onpointerdown = e => { if (txt) e.preventDefault(); }; return b; };
  const chip = (t, on, f) => keep(el('button', { class: 'chip' + (on ? ' on' : ''), 'aria-pressed': !!on, onclick: f }, t));
  function colorPad(L, now, f) {
    const box = el('div', { style: 'display:flex;flex-wrap:wrap;max-width:300px' }), extra = now && !L.includes(now) ? [now] : [];
    box.append(...[...L, ...extra].map(c => keep(el('button', { class: 'sw' + (c === now ? ' on' : ''), 'aria-label': 'لون ' + c, onclick: () => f(c) }, el('i', { style: `--c:${c}` })))));
    const i = el('input', { type: 'color', value: now || '#b81f57', 'aria-label': 'لون من اختيارج' }); i.onchange = () => f(i.value); box.append(el('label', { class: 'sw pick' }, el('i'), i));
    return box;
  }
  function opts() {
    const o = $('opts'), t = T.tool, s = T[t], set = (k, v) => { s[k] = v; saveT(); styleText(); opts(); }, gap = () => el('span', { class: 'gap' });
    const cols = L => { const d = colorPad(L, s.c, c => set('c', c)); d.style.cssText = 'display:flex'; return d; };
    const wid = (L, z) => L.map(w => keep(el('button', { class: 'wd' + (s.w === w ? ' on' : ''), 'aria-label': 'السماكة ' + ar(w), onclick: () => set('w', w) }, el('i', { style: `width:${z(w)}px;height:${z(w)}px` }))));
    const k = [];
    if (t === 'pen') k.push(...[['b', 'جاف'], ['f', 'حبر'], ['p', 'رصاص']].map(([v, n]) => chip(n, s.k === v, () => set('k', v))), gap(), cols(INKS), gap(), ...wid([1.2, 2.4, 4, 7], w => 3 + w * 2.2), gap(), chip('أشكال بالتعليق', s.hold, () => { set('hold', s.hold ? 0 : 1); toast(s.hold ? 'الحين إذا وقفتي القلم آخر الخط، يتحول لشكل مرتب.' : 'انطفى. الخطوط تتم مثل ما ترسمينها.'); }));
    if (t === 'hl') k.push(cols(HLS), gap(), ...wid([10, 18, 28, 40], w => 5 + w * .5));
    if (t === 'eraser') k.push(chip('يمسح اللي يلمسه', s.m === 'part', () => set('m', 'part')), chip('يمسح الخط كله', s.m === 'all', () => set('m', 'all')), gap(), ...wid([12, 22, 44], w => w * .55));
    if (t === 'shape') k.push(...[['line', 'خط'], ['arrow', 'سهم'], ['rect', 'مربع'], ['ell', 'دائرة'], ['tri', 'مثلث']].map(([v, n]) => chip(n, s.g === v, () => set('g', v))), chip('تعبئة', s.fl, () => set('fl', s.fl ? 0 : 1)), gap(), cols(INKS), gap(), ...wid([1.2, 2.4, 4, 7], w => 3 + w * 2.2));
    if (t === 'lasso') k.push(clip ? chip('لصق', 0, () => paste(clip)) : el('span', { class: 'chip', style: 'padding-top:7px' }, 'حوطي أي شي عشان تحركينه أو تكبرينه'), chip('تحديد الصفحة كلها', 0, () => { const p = P[cur()]; if (p?.items?.length) pick(p, p.items); }));
    if (t === 'text') { // one short row: lists of choices open from their button
      const B = (k_, n, f, css = 'font-weight:800') => keep(el('button', { class: 'ic', title: n, 'aria-label': n, onclick: f }, ICON[k_] ? icon(k_) : el('span', { style: css + ';font-size:19px' }, k_)));
      const list = (rows) => e => menu(e.currentTarget, el('div', {}, rows.map(([n, f, css]) => keep(el('button', { class: 'row', style: css || '', onclick: () => { closeMenu(); f(); } }, n)))));
      const pad = (L, f, none) => e => menu(e.currentTarget, el('div', { style: 'display:flex;flex-wrap:wrap;max-width:280px' }, [...L.map(c => keep(el('button', { class: 'sw', 'aria-label': 'لون ' + c, onclick: () => { closeMenu(); f(c); } }, el('i', { style: '--c:' + c })))), none && keep(el('button', { class: 'chip', onclick: () => { closeMenu(); f('transparent'); } }, 'بدون'))].filter(Boolean)));
      const fname = (Ink.FONTS.find(([f]) => f === s.f) || Ink.FONTS[0])[1], swatch = el('i', { style: `--c:${s.c}` });
      k.push(keep(el('button', { class: 'chip', onclick: list([['نص', () => fmt('formatBlock', 'div')], ['عنوان', () => fmt('formatBlock', 'h2'), 'font-weight:700;font-size:19px'], ['عنوان كبير', () => fmt('formatBlock', 'h1'), 'font-weight:800;font-size:23px']]) }, 'نوع الفقرة ▾')),
        keep(el('button', { class: 'chip', style: `font-family:"${s.f}"`, onclick: list(Ink.FONTS.map(([f, n]) => [n, () => picked() ? fmt('fontName', f) : set('f', f), `font-family:"${f}";font-size:19px`])) }, fname + ' ▾')), gap(),
        chip('أصغر', 0, () => sizeBy(-2)), el('span', { class: 'chip', style: 'padding-top:7px' }, ar(s.s)), chip('أكبر', 0, () => sizeBy(2)), gap(),
        B('B', 'عريض', () => picked() ? fmt('bold') : set('b', s.b ? 0 : 1)), B('I', 'مائل', () => fmt('italic'), 'font-style:italic;font-weight:600'), B('U', 'خط تحت', () => fmt('underline'), 'text-decoration:underline;font-weight:600'), B('S', 'مشطوب', () => fmt('strikeThrough'), 'text-decoration:line-through;font-weight:600'),
        keep(el('button', { class: 'sw', title: 'لون الكلام', 'aria-label': 'لون الكلام', onclick: e => menu(e.currentTarget, colorPad(INKS, s.c, c => { closeMenu(); picked() ? fmt('foreColor', c) : set('c', c); })) }, swatch)), B('hl', 'تظليل', pad(HLS, c => fmt('hiliteColor', c), 1)), gap(),
        B('ar', 'يمين', () => txt ? fmt('justifyRight') : set('al', 'r')), B('ac', 'وسط', () => txt ? fmt('justifyCenter') : set('al', 'c')), B('al', 'يسار', () => txt ? fmt('justifyLeft') : set('al', 'l')), gap(),
        B('ul', 'نقاط', () => fmt('insertUnorderedList')), B('ol', 'أرقام', () => fmt('insertOrderedList')), B('chk', 'قائمة مهام', checklist), txt && chip('تم', 1, commitText));
    }
    if (t === 'hand') k.push(el('span', { class: 'chip', style: 'padding-top:7px' }, 'حركي الصفحة بصبعج أو بالقلم. وروابط البلانر تفتح بضغطة.'));
    o.replaceChildren(...k.filter(Boolean));
  }

  // pages
  const putPages = pages => { const it = item(); Store.put('items', { ...it, pages, updated: Date.now() }); rebuild(); };
  function rebuild() { const old = new Map(P.map(p => [p.id, p])), here = P[pi]?.id; commitText(); drop(); P = item().pages.map(m => { const p = old.get(m.id); old.delete(m.id); return p ? Object.assign(p, { t: m.t, c: m.c, w: m.w, h: m.h, bk: m.bk }) : mk(m); }); old.forEach(p => p.el?.remove()); pi = P.findIndex(p => p.id === here); if (pi < 0) pi = 0; layout(); P.forEach(p => soft(p)); moved(true); if (!$('thumbs').hidden) thumbs(); }
  const like = p => p && !p.pdf ? { t: p.t, c: p.c, w: p.w, h: p.h } : { t: 'ruled', c: '#ffffff', w: p?.w > p?.h ? Ink.H0 : Ink.W0, h: p?.w > p?.h ? Ink.W0 : Ink.H0 };
  async function addPage(i, L) { await save(); const a = item().pages.slice(); L ||= [{ id: uid('p'), ...like(P[i]) }]; a.splice(i + 1, 0, ...L); putPages(a); side() ? slide(i + 1) : go(i + 1); }
  async function fromFile(i) {
    const F = await pickFiles('application/pdf,image/*', true); let L = [];
    for (const f of F) try {
      if (/pdf$/i.test(f.type || f.name)) L.push(...await Ink.pdfPages(await Store.addBlob(f, 'application/pdf')));
      else { const s = await Ink.shrink(f), b = await Store.addBlob(s.blob), land = s.w > s.h, w = land ? Ink.H0 : Ink.W0, h = land ? Ink.W0 : Ink.H0, k = Math.min(w / s.w, h / s.h), m = { id: uid('p'), t: 'blank', c: '#ffffff', w, h }; m.u = await Store.putContent(m.id, { items: [{ t: 'i', id: uid('i'), b, x: Ink.r2((w - s.w * k) / 2), y: Ink.r2((h - s.h * k) / 2), w: Ink.r2(s.w * k), h: Ink.r2(s.h * k) }] }); L.push(m); }
    } catch { toast(`ما قدرت أفتح «${f.name}».`); }
    if (L.length) addPage(i, L);
  }
  async function dup(i) { await save(); const p = P[i], m = { ...item().pages[i], id: uid('p') }, c = await Store.getContent(p.id, p.u || 0); m.u = c ? await Store.putContent(m.id, c.d) : 0; addPage(i, [m]); }
  async function delPage(i) {
    if (P.length < 2) return toast('الدفتر لازم تكون فيه صفحة وحدة على الأقل.');
    if (!await ask(`تمسحين صفحة ${ar(i + 1)}؟`, 'كل اللي مكتوب فيها ينمسح وما يرجع.', 'امسحيها')) return;
    const m = item().pages[i]; P[i].dirty = 0; await save(); if (pi === i) pi = i ? i - 1 : 1; putPages(item().pages.filter(q => q.id !== m.id)); Store.drop(m.id);
  }
  const swapPage = async (i, j) => { if (j < 0 || j >= P.length) return; await save(); const a = item().pages.slice(); [a[i], a[j]] = [a[j], a[i]]; putPages(a); };
  const flag = async i => { await save(); const a = item().pages.slice(), on = !a[i].bk; a[i] = { ...a[i], bk: on ? 1 : 0 }; putPages(a); mark(); toast(on ? 'انحفظت الصفحة. تلقينها بزر الصفحات، وبالمفضلة على الرف.' : 'انشال البوك مارك.'); };
  const mark = () => { const on = !!P[cur()]?.bk, b = $('eMark'); if (b.dataset.on === String(on)) return; b.dataset.on = on; b.setAttribute('aria-pressed', on); b.firstChild.setAttribute('fill', on ? 'currentColor' : 'none'); };
  function paperDlg(i, all) {
    const p = P[i]; if (p.pdf) return toast('هالصفحة من ملف PDF، وورقها ما يتغير.'); let t = p.t, c = p.c; const box = el('div');
    const draw = () => box.replaceChildren(...paperPick(t, c, p.w > p.h, (a, b) => { t = a; c = b; draw(); })); draw();
    dialog('نوع الورق', box, [{ t: 'لهالصفحة', main: 1, f: async () => { closeDlg(); await save(); putPages(item().pages.map((m, j) => j === i ? { ...m, t, c } : m)); } }, { t: 'لكل الصفحات', f: async () => { closeDlg(); await save(); putPages(item().pages.map(m => m.pdf ? m : { ...m, t, c })); } }, { t: 'إلغاء' }]);
  }
  async function asCover(i) { const p = P[i]; if (p.state !== 2) return; const c = await Ink.pageCanvas(p, p.items, .7), b = await Store.addBlob(await Ink.toBlob(c, 'image/jpeg', .88)); const it = item(); Store.put('items', { ...it, cover: { ...it.cover, img: b, nl: 1 } }); toast('صارت كفر الدفتر.'); }
  const pageMenu = i => [
    { t: 'خليها كفر الدفتر', i: 'cover', f: () => asCover(i) }, { t: P[i].bk ? 'شيلي البوك مارك' : 'بوك مارك', i: 'mark', f: () => flag(i) }, { t: 'تغيير الورق', i: 'paper', f: () => paperDlg(i) }, { t: 'تكرار الصفحة', i: 'copy', f: () => dup(i) },
    { t: 'نزّلي الصفحة كصورة', i: 'export', f: () => pngPage(i) }, i > 0 && { t: 'قدميها', i: 'up', f: () => swapPage(i, i - 1) }, i < P.length - 1 && { t: 'أخريها', i: 'down', f: () => swapPage(i, i + 1) }, null, { t: 'مسح الصفحة', i: 'trash', bad: 1, f: () => delPage(i) }];
  async function pngPage(i) { const p = P[i]; commitText(); if (p.state !== 2) return; toast('أجهز الصورة…', 0); offerFile(`${cleanName(item().title)} ${i + 1}.png`, await Ink.toBlob(await Ink.pageCanvas(p, p.items, 2.5))); }
  let thIO, onlyBk = false;
  function thumbs() {
    const t = $('thumbs'), top = t.scrollTop, now = cur(); t.hidden = false; thIO?.disconnect();
    thIO = new IntersectionObserver(E => E.forEach(async e => { if (!e.isIntersecting) return; thIO.unobserve(e.target); const p = P[e.target.dataset.n]; if (!p) return; try { const L = p.items || (await Store.getContent(p.id, p.u || 0))?.d.items || [], c = await Ink.pageCanvas(p, L, .38); e.target.width = c.width; e.target.height = c.height; e.target.getContext('2d').drawImage(c, 0, 0); } catch { } }), { root: t, rootMargin: '300px' });
    const list = P.map((p, i) => [p, i]).filter(([p]) => !onlyBk || p.bk).map(([p, i]) => { const c = el('canvas', { width: Math.round(p.w * .38), height: Math.round(p.h * .38) }); c.dataset.n = i; thIO.observe(c); return el('div', { class: 'th' + (i === now ? ' on' : '') }, el('button', { class: 'open', 'aria-label': 'صفحة ' + ar(i + 1), onclick: () => { go(i); if (innerWidth < 900) t.hidden = true; else thumbs(); } }, c), el('div', {}, el('span', { style: 'display:flex;align-items:center;gap:4px' }, p.bk && (() => { const k = icon('mark', 20); k.setAttribute('fill', 'currentColor'); k.style.color = 'var(--hot)'; return k; })(), ar(i + 1)), el('button', { class: 'ic', 'aria-label': 'خيارات الصفحة', onclick: e => menu(e.currentTarget, pageMenu(i)) }, icon('dots')))); });
    t.replaceChildren(el('header', {}, 'الصفحات', el('span', {}, chip('البوك مارك', onlyBk, () => { onlyBk = !onlyBk; thumbs(); }), el('button', { class: 'ic', 'aria-label': 'إغلاق', onclick: () => t.hidden = true }, icon('close')))), list.length ? el('div', { class: 'list' }, list) : el('p', {}, 'ما حطيتي بوك مارك على أي صفحة. افتحي الصفحة واضغطي زر البوك مارك فوق.'));
    t.scrollTop = top; if (!top) t.querySelector('.on')?.scrollIntoView({ block: 'center' });
  }

  // open, close, buttons
  function open(i, at_) {
    id = i; pi = 0; over = 0; const it = item(); P = it.pages.map(mk); undo = []; redo = []; sel = null; $('ed').hidden = false; $('lib').hidden = true; $('eTitle').textContent = it.title; stage.replaceChildren(more);
    VW = 0; size(); layout(); cam = { s: fitS(), x: VW / 2, y: 14 }; tools(); buttons(); let n = 0; try { n = +localStorage['pg:' + i] || 0; } catch { } pi = Math.min(at_ ?? n, P.length - 1); cam.s = fitS(); delete $('eMark').dataset.on; go(pi);
  }
  async function close() {
    if (!id) return; commitText(); drop(); stopGlide(); if (item() && !item().gone) await save().catch(() => { }); P.forEach(p => { if (p.base) p.base.width = 0; }); id = null; P = []; stage.replaceChildren(); crisp.width = wet.width = 0; VW = 0;
    $('thumbs').hidden = true; $('ed').hidden = true; $('lib').hidden = false; Store.reload();
  }
  $('eBack').onclick = close; $('eMark').onclick = () => flag(cur()); $('eUndo').onclick = doUndo; $('eRedo').onclick = doRedo; $('ePages').onclick = $('pgno').onclick = () => $('thumbs').hidden ? thumbs() : $('thumbs').hidden = true; $('zoom').onclick = () => { const y = (VH / 2 - cam.y) / cam.s; cam.s = fitS(); cam.x = VW / 2; cam.y = VH / 2 - y * cam.s; moved(true); };
  $('eTitle').onclick = async () => { const t = await askText('اسم الدفتر', item().title); if (t) Store.put('items', { ...item(), title: t }); };
  $('eAdd').onclick = e => { const i = cur(); menu(e.currentTarget, [{ t: 'صفحة بنفس الورق', i: 'addpage', f: () => addPage(i) }, { t: 'صفحة بورق ثاني', i: 'paper', f: () => { let t = 'ruled', c = '#ffffff', p = P[i]; const box = el('div'), draw = () => box.replaceChildren(...paperPick(t, c, p.w > p.h, (a, b) => { t = a; c = b; draw(); })); draw(); dialog('صفحة جديدة', box, [{ t: 'أضيفيها', main: 1, f: () => { closeDlg(); addPage(i, [{ id: uid('p'), ...like(p), t, c }]); } }, { t: 'إلغاء' }]); } }, { t: 'من ملف PDF أو صورة', i: 'import', f: () => fromFile(i) }, { t: 'نسخة من هالصفحة', i: 'copy', f: () => dup(i) }]); };
  $('eMore').onclick = e => { const i = cur(), it = item(); menu(e.currentTarget, [{ t: 'نزّلي الدفتر PDF', i: 'export', f: async () => { commitText(); await save(); exportItem(item()); } }, it.pages[0]?.pdf && { t: 'نزّلي الملف الأصلي', i: 'export', f: async () => offerFile(cleanName(it.title) + '.pdf', await Store.getBlob(it.pages[0].pdf.b)) }, { t: 'تغيير كفر الدفتر', i: 'cover', f: () => coverDlg(it) }, { t: 'طريقة التقليب', i: 'flip', f: () => menu($('eMore'), [['ltr', 'على جنب، مثل GoodNotes'], ['rtl', 'على جنب، مثل الكتاب العربي'], ['down', 'وحدة تحت الثانية']].map(([v, t]) => ({ t: (T.flip === v ? '✓ ' : '') + t, f: () => { const i = cur(); T.flip = v; saveT(); drop(); commitText(); cam.s = fitS(); layout(); cam.x = VW / 2; go(i); } }))) }, null, ...pageMenu(i)]); };
  addEventListener('keydown', e => {
    if (!id || e.target.closest('input,textarea,[contenteditable=true]') || $('dlg').open) return; const m = e.ctrlKey || e.metaKey, k = e.code;
    if (m && k === 'KeyZ') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); } else if (m && k === 'KeyY') { e.preventDefault(); doRedo(); }
    else if (m && k === 'KeyC' && sel) { clip = [...sel.set]; opts(); } else if ((k === 'Delete' || k === 'Backspace') && sel) { e.preventDefault(); delSel(); } else if (k === 'Escape') drop();
    else if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); slide(cur() + (k === 'PageDown' ? 1 : -1)); }
    else if (side() && (k === 'ArrowRight' || k === 'ArrowLeft')) { e.preventDefault(); slide(pi + (k === 'ArrowRight' ? 1 : -1) * sgn()); }
  });
  addEventListener('paste', e => { if (!id || e.target.closest('input,textarea,[contenteditable=true]')) return; const F = [...e.clipboardData.files].filter(f => f.type.startsWith('image/')); if (F.length) { e.preventDefault(); putPics(F); } else if (clip) paste(clip); });
  view.addEventListener('dragover', e => e.preventDefault()); view.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); putPics([...e.dataTransfer.files].filter(f => f.type.startsWith('image/'))); });

  return { open, close, save, get id() { return id; }, get pages() { return P; }, get cam() { return cam; } };
})();
