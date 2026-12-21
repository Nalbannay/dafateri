// Geometry and drawing: strokes, text, pictures, paper templates, covers, and the PDF export that reuses them.
// Units: a portrait page is 794 x 1123, the size of A4 at 96 dpi.
'use strict';
const Ink = (() => {
  const W0 = 794, H0 = 1123, r2 = v => Math.round(v * 100) / 100;
  const stride = k => k === 'f' || k === 'p' ? 3 : 2;
  const cmdC = new WeakMap(), pathC = new WeakMap(), boxC = new WeakMap(), lineC = new WeakMap();
  const memo = (m, k, f) => { let v = m.get(k); if (!v) m.set(k, v = f(k)); return v; };
  const pts = it => { const n = stride(it.k), o = []; for (let i = 0; i < it.p.length; i += n) o.push(n === 3 ? [it.p[i], it.p[i + 1], it.p[i + 2]] : [it.p[i], it.p[i + 1]]); return o; };

  function smooth(P) {
    const c = [['M', P[0][0], P[0][1]]];
    if (P.length === 1) return c.push(['L', P[0][0] + .01, P[0][1]]), c;
    for (let i = 1; i < P.length - 1; i++) c.push(['Q', P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2]);
    const l = P[P.length - 1]; c.push(['L', l[0], l[1]]);
    return c;
  }
  // variable-width ink: the outline around a pressure-sensitive line
  function outline(P, w, k) {
    const rad = pr => w / 2 * (k === 'p' ? .55 + .7 * pr : .3 + 1.35 * pr);
    let R = P.map(p => rad(p[2]));
    for (let j = 0; j < 2; j++) R = R.map((r, i) => (r * 2 + (R[i - 1] ?? r) + (R[i + 1] ?? r)) / 4);
    const poly = [], A = [], B = [], n = P.length;
    if (n === 1 || Math.hypot(P[n - 1][0] - P[0][0], P[n - 1][1] - P[0][1]) < .4 && n < 4) {
      const r = Math.max(...R) * 1.1; for (let i = 0; i < 12; i++) poly.push([P[0][0] + r * Math.cos(i * Math.PI / 6), P[0][1] + r * Math.sin(i * Math.PI / 6)]);
    } else {
      const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
      let nx = 0, ny = 0;
      for (let i = 0; i < n; i++) {
        const [x, y] = P[i], a = P[i - 1] || P[i], b = P[i + 1] || P[i], r = R[i];
        const ux = x - a[0], uy = y - a[1], vx = b[0] - x, vy = b[1] - y;
        if (i && i < n - 1 && ux * vx + uy * vy < 0) {
          const l = Math.hypot(ux, uy) || 1, ox = -uy / l * r, oy = ux / l * r;
          for (let t = 0; t <= 6; t++) { const p = rot(ox, oy, -Math.PI * t / 6), q = rot(-ox, -oy, Math.PI * t / 6); A.push([x + p[0], y + p[1]]); B.push([x + q[0], y + q[1]]); }
          continue;
        }
        const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
        if (l > .001) { nx = -dy / l; ny = dx / l; }
        A.push([x + nx * r, y + ny * r]); B.push([x - nx * r, y - ny * r]);
      }
      const cap = (c, e) => { const o = []; for (let t = 1; t < 6; t++) { const q = rot(e[0] - c[0], e[1] - c[1], -Math.PI * t / 6); o.push([c[0] + q[0], c[1] + q[1]]); } return o; };
      poly.push(...A, ...cap(P[n - 1], A[A.length - 1]), ...B.reverse(), ...cap(P[0], B[B.length - 1]));
    }
    const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], s = m(poly[poly.length - 1], poly[0]), c = [['M', ...s]];
    poly.forEach((p, i) => c.push(['Q', ...p, ...m(p, poly[(i + 1) % poly.length])]));
    c.push(['Z']);
    return c;
  }
  const fills = it => stride(it.k) === 3 && !it.sh;
  const cmds = it => memo(cmdC, it, () => {
    const P = pts(it);
    if (it.sh) return P.map((p, i) => [i ? 'L' : 'M', p[0], p[1]]);
    return fills(it) ? outline(P, it.w, it.k) : smooth(P);
  });
  function toPath(c) {
    const p = new Path2D();
    for (const a of c) a[0] === 'M' ? p.moveTo(a[1], a[2]) : a[0] === 'L' ? p.lineTo(a[1], a[2]) : a[0] === 'Q' ? p.quadraticCurveTo(a[1], a[2], a[3], a[4]) : p.closePath();
    return p;
  }

  // text
  const FONTS = [['Tajawal', 'تجوال'], ['Amiri', 'أميري'], ['Noto Naskh Arabic', 'نسخ'], ['Aref Ruqaa', 'رقعة'], ['Cairo', 'القاهرة'], ['Reem Kufi', 'كوفي'], ['Marhey', 'مرحي']];
  const fontOf = it => `${it.b ? '700 ' : ''}${it.s}px "${it.f}",Tajawal,sans-serif`;
  const LH = 1.5, mctx = document.createElement('canvas').getContext('2d');
  const isAr = s => /[\u0590-\u08ff\ufb1d-\ufefc]/.test(s);
  const lines = it => memo(lineC, it, () => {
    mctx.font = fontOf(it);
    const o = [];
    for (const para of it.v.split('\n')) {
      let l = '';
      for (const w of para.split(' ')) {
        const t = l ? l + ' ' + w : w;
        if (l && mctx.measureText(t).width > it.w + .5) { o.push(l); l = w; } else l = t;
      }
      o.push(l);
    }
    return o;
  });

  // typed text with formatting ('r'): the browser lays it out once, then it is painted word by word
  const RTAGS = ['div', 'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'span', 'font', 'ul', 'ol', 'li', 'h1', 'h2'];
  const rclean = h => DOMPurify.sanitize(h || '', { ALLOWED_TAGS: RTAGS, ALLOWED_ATTR: ['style', 'class', 'color', 'face', 'size', 'dir'] });
  const rcss = it => `font:${it.b ? 700 : 400} ${it.s}px "${it.f}",Tajawal,sans-serif;color:${it.c};text-align:${it.al === 'c' ? 'center' : it.al === 'l' ? 'left' : it.al === 'r' ? 'right' : 'start'}`;
  let rdiv = null, fver = 0; try { document.fonts.addEventListener('loadingdone', () => fver++); } catch { }
  const rcache = new WeakMap();
  function rlay(it) {
    const hit = rcache.get(it); if (hit && hit.v === fver) return hit.L;
    if (!rdiv) { rdiv = document.createElement('div'); rdiv.setAttribute('aria-hidden', 'true'); document.body.append(rdiv); }
    const d = rdiv, z = it.z || 1; d.className = 'rt' + (it.lh ? ' ruled' : ''); d.dir = it.d || 'rtl';
    d.style.cssText = rcss(it) + `;position:absolute;left:-30000px;top:0;visibility:hidden;width:${it.w / z}px`; d.innerHTML = rclean(it.v);
    const o = d.getBoundingClientRect(), ops = [], clear = /rgba\(\d+, \d+, \d+, 0\)|transparent/;
    const walk = n => {
      if (n.nodeType === 3) {
        const cs = getComputedStyle(n.parentElement), fs = parseFloat(cs.fontSize), font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; mctx.font = font;
        const asc = mctx.measureText('أ').fontBoundingBoxAscent ?? fs * .95; let un = 0, st = 0;
        for (let e = n.parentElement; e; e = e.parentElement) { const l = getComputedStyle(e).textDecorationLine || ''; if (/underline/.test(l)) un = 1; if (/line-through/.test(l)) st = 1; if (e === d) break; }
        const put = (a, b) => {
          const g = document.createRange(); g.setStart(n, a); g.setEnd(n, b); const q = [...g.getClientRects()].filter(r => r.width); if (!q.length) return;
          if (new Set(q.map(r => Math.round(r.top))).size > 1 && b - a > 1) { let k = a, top = null; for (let c = a; c < b; c++) { g.setStart(n, c); g.setEnd(n, c + 1); const y = Math.round(g.getBoundingClientRect().top); if (top !== null && y !== top) { put(k, c); k = c; } top = y; } if (k > a) put(k, b); return; }
          const l = Math.min(...q.map(r => r.left)), r = Math.max(...q.map(r => r.right));
          ops.push(['t', l - o.left, q[0].top - o.top + asc, n.data.slice(a, b), font, cs.color, cs.direction, un, st, r - l, fs]);
        };
        for (const w of n.data.matchAll(/\S+/g)) put(w.index, w.index + w[0].length);
        return;
      }
      if (n.nodeType !== 1) return; const cs = getComputedStyle(n);
      if (n !== d && !clear.test(cs.backgroundColor)) for (const r of cs.display === 'inline' ? [...n.getClientRects()] : [n.getBoundingClientRect()]) ops.push(['bg', r.left - o.left, r.top - o.top, r.width, r.height, cs.backgroundColor]);
      if (n.tagName === 'LI') {
        const r = n.getBoundingClientRect(), fs = parseFloat(cs.fontSize), lh = parseFloat(cs.lineHeight) || fs * 1.5, rtl = cs.direction === 'rtl', L = n.parentElement, top = r.top - o.top;
        if (L.classList.contains('chk')) { const s = fs * .9; ops.push(['chk', rtl ? r.right - o.left - fs * .1 - s : r.left - o.left + fs * .1, top + (lh - s) / 2, s, n.classList.contains('done') ? 1 : 0]); }
        else if (L.tagName === 'UL') ops.push(['dot', rtl ? r.right - o.left + 14 : r.left - o.left - 14, top + lh / 2, fs * .15, cs.color]);
        else ops.push(['num', rtl ? r.right - o.left + 14 : r.left - o.left - 14, top + lh / 2, [...L.children].indexOf(n) + 1 + '.', `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, cs.color, cs.direction]);
      }
      n.childNodes.forEach(walk);
    };
    walk(d); const L = { h: o.height, ops }; d.innerHTML = ''; rcache.set(it, { v: fver, L }); return L;
  }
  function rpaint(x, it) {
    const L = rlay(it), z = it.z || 1; x.save(); x.translate(it.x, it.y); if (z !== 1) x.scale(z, z); x.textBaseline = 'alphabetic';
    for (const o of L.ops) if (o[0] === 'bg') { x.fillStyle = o[5]; x.fillRect(o[1], o[2], o[3], o[4]); }
    for (const o of L.ops) {
      if (o[0] === 't') { x.font = o[4]; x.fillStyle = o[5]; x.direction = o[6]; x.textAlign = 'left'; x.fillText(o[3], o[1], o[2]); const th = Math.max(1, o[10] / 15); if (o[7]) x.fillRect(o[1], o[2] + o[10] * .14, o[9], th); if (o[8]) x.fillRect(o[1], o[2] - o[10] * .3, o[9], th); }
      else if (o[0] === 'dot') { x.fillStyle = o[4]; x.beginPath(); x.arc(o[1], o[2], o[3], 0, 7); x.fill(); }
      else if (o[0] === 'num') { x.font = o[4]; x.fillStyle = o[5]; x.direction = o[6]; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(o[3], o[1], o[2]); x.textBaseline = 'alphabetic'; }
      else if (o[0] === 'chk') { const [, a, b, s, d] = o; x.lineWidth = 2; x.strokeStyle = x.fillStyle = '#b81f57'; x.beginPath(); x.roundRect ? x.roundRect(a, b, s, s, s * .22) : x.rect(a, b, s, s); d ? x.fill() : x.stroke(); if (d) { x.strokeStyle = '#fff'; x.lineWidth = s * .14; x.lineCap = 'round'; x.beginPath(); x.moveTo(a + s * .22, b + s * .52); x.lineTo(a + s * .43, b + s * .72); x.lineTo(a + s * .78, b + s * .3); x.stroke(); } }
    }
    x.restore();
  }
  const fontsReady = async items => {
    const set = new Set((items || []).filter(i => i.t === 't' || i.t === 'r').flatMap(i => [(i.b ? '700 ' : '') + `20px "${i.f}"`, ...(i.t === 'r' ? FONTS.filter(([f]) => i.v.includes(f) || f === i.f).flatMap(([f]) => [`20px "${f}"`, `700 20px "${f}"`]) : [])]));
    await Promise.all([...set].map(f => document.fonts.load(f, 'أبa').catch(() => { })));
  };

  const box = it => memo(boxC, it, () => {
    if (it.t === 't') return [it.x, it.y, it.x + it.w, it.y + lines(it).length * it.s * LH];
    if (it.t === 'r') return [it.x, it.y, it.x + it.w, it.y + Math.max(rlay(it).h, it.s) * (it.z || 1)];
    if (it.t === 'i') {
      const cx = it.x + it.w / 2, cy = it.y + it.h / 2, c = Math.abs(Math.cos(it.r || 0)), s = Math.abs(Math.sin(it.r || 0));
      const hw = (it.w * c + it.h * s) / 2, hh = (it.w * s + it.h * c) / 2;
      return [cx - hw, cy - hh, cx + hw, cy + hh];
    }
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const n = stride(it.k), m = it.w / 2 + 1;
    for (let i = 0; i < it.p.length; i += n) { const x = it.p[i], y = it.p[i + 1]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
    return [a - m, b - m, c + m, d + m];
  });
  const boxOf = L => L.map(box).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [1e9, 1e9, -1e9, -1e9]);

  // decoded pictures
  const imgs = new Map(), waiting = new Set();
  function img(b, done) {
    const v = imgs.get(b);
    if (v) return v;
    if (!waiting.has(b)) {
      waiting.add(b);
      Store.blobURL(b).then(u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; }))
        .then(i => { imgs.set(b, i); done?.(); }, () => { }).finally(() => waiting.delete(b));
    } else if (done) setTimeout(() => imgs.has(b) && done(), 400);
    return null;
  }
  const needImgs = L => Promise.all((L || []).filter(i => i.t === 'i').map(i => new Promise(r => { const t = setTimeout(r, 15000); if (img(i.b, () => { clearTimeout(t); r(); })) { clearTimeout(t); r(); } })));

  const isDark = c => { const n = parseInt(c.slice(1), 16); return (n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11 < 110; };
  function drawItem(x, it, dark, redraw) {
    if (it.t === 's') {
      const p = memo(pathC, it, () => toPath(cmds(it)));
      if (it.k === 'h') { x.save(); if (dark) x.globalAlpha = .35; else x.globalCompositeOperation = 'multiply'; }
      if (it.k === 'p') { x.save(); x.globalAlpha = .72; }
      if (it.fl) { x.save(); x.globalAlpha = .22; x.fillStyle = it.c; x.fill(p); x.restore(); }
      if (fills(it)) { x.fillStyle = it.c; x.fill(p); }
      else { x.strokeStyle = it.c; x.lineWidth = it.w; x.lineCap = x.lineJoin = 'round'; x.stroke(p); }
      if (it.k === 'h' || it.k === 'p') x.restore();
    } else if (it.t === 'r') rpaint(x, it);
    else if (it.t === 't') {
      x.font = fontOf(it); x.fillStyle = it.c; x.textBaseline = 'alphabetic';
      const rtl = isAr(it.v); x.direction = rtl ? 'rtl' : 'ltr';
      const al = it.al || (rtl ? 'r' : 'l'); x.textAlign = al === 'c' ? 'center' : al === 'r' ? 'right' : 'left';
      const px = al === 'c' ? it.x + it.w / 2 : al === 'r' ? it.x + it.w : it.x;
      const m = x.measureText('أ'), up = m.fontBoundingBoxAscent ?? it.s * .95, base = (it.s * LH - up - (m.fontBoundingBoxDescent ?? it.s * .3)) / 2 + up; // same baseline as the box she typed in
      lines(it).forEach((l, i) => x.fillText(l, px, it.y + it.s * LH * i + base));
    } else {
      const i = img(it.b, redraw);
      x.save(); x.translate(it.x + it.w / 2, it.y + it.h / 2); x.rotate(it.r || 0);
      if (i) x.drawImage(i, -it.w / 2, -it.h / 2, it.w, it.h);
      else { x.fillStyle = '#e9c3cf66'; x.fillRect(-it.w / 2, -it.h / 2, it.w, it.h); }
      x.restore();
    }
  }
  const drawItems = (x, L, dark, redraw, skip) => {
    for (const it of L) if (it.k === 'h' && !skip?.has(it)) drawItem(x, it, dark, redraw);
    for (const it of L) if (it.k !== 'h' && !skip?.has(it)) drawItem(x, it, dark, redraw);
  };

  // paper
  const PAPERS = [['#ffffff', 'أبيض'], ['#fbf5e4', 'كريمي'], ['#fdeaf0', 'وردي'], ['#eef4fb', 'سماوي'], ['#2b2530', 'ليلي']];
  const TPL = [['ruled', 'مسطر'], ['blank', 'فاضي'], ['grid', 'مربعات'], ['dots', 'نقاط'], ['cornell', 'كورنيل'], ['todo', 'مهام'], ['day', 'يومي'], ['week', 'أسبوعي'], ['month', 'شهري'], ['book', 'مراجعة كتاب']];
  function paper(x, tpl, w, h, col, k = 1) { // k thickens the lines for small previews
    const dark = isDark(col), ln = dark ? '#6a5a70' : '#e3bcc9', ink = dark ? '#f1dbe5' : '#7a3b55';
    x.fillStyle = col; x.fillRect(0, 0, w, h);
    x.lineWidth = k; x.strokeStyle = ln; x.fillStyle = ln; x.lineCap = 'butt';
    const L = (a, b, c, d) => { x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); };
    const rows = (a, b, y0, y1, g = 34) => { for (let y = y0; y <= y1; y += g) L(a, y, b, y); };
    const T = (s, px, y, z = 20, al = 'right') => { x.save(); x.fillStyle = ink; x.direction = 'rtl'; x.textAlign = al; x.textBaseline = 'alphabetic'; x.font = `700 ${z}px Tajawal,sans-serif`; x.fillText(s, px, y); x.restore(); };
    const box = (a, b, c, d, r = 12) => { x.beginPath(); x.roundRect ? x.roundRect(a, b, c, d, r) : x.rect(a, b, c, d); x.stroke(); };
    const tick = (r, y) => box(r - 20, y - 18, 20, 20, 5);
    const m = 48, R = w - m;
    if (tpl === 'ruled') rows(m * .6, w - m * .6, 104, h - 40);
    if (tpl === 'grid') { x.globalAlpha = .7; for (let a = 27; a < w; a += 28) L(a, 0, a, h); for (let b = 27; b < h; b += 28) L(0, b, w, b); x.globalAlpha = 1; }
    if (tpl === 'dots') { x.beginPath(); for (let a = 27; a < w; a += 28) for (let b = 27; b < h; b += 28) { x.moveTo(a + 1.5 * k, b); x.arc(a, b, k > 1 ? 4 : 1.5, 0, 7); } x.fill(); }
    if (tpl === 'cornell') { const c = w * .7, d = h - 210; L(0, 96, w, 96); L(c, 96, c, d); L(0, d, w, d); rows(24, c - 16, 140, d - 14); T('العنوان', R + 20, 60); T('كلمات مهمة', R + 20, 130, 17); T('الملخص', R + 20, d + 34, 17); }
    if (tpl === 'todo') { T('مهامي', R, 76, 34); T('التاريخ:', m + 210, 74, 18); L(m, 78, m + 140, 78); for (let y = 140; y < h - 40; y += 42) { tick(R, y); L(m, y + 4, R - 34, y + 4); } }
    if (tpl === 'day') {
      T('يومي', R, 76, 34); T('التاريخ:', m + 210, 74, 18); L(m, 78, m + 140, 78);
      const c = w * .54; T('أهم ثلاث أشياء', R, 130); for (let i = 0; i < 3; i++) { tick(R, 170 + i * 40); L(c + 20, 174 + i * 40, R - 34, 174 + i * 40); }
      T('المهام', R, 312); for (let y = 352; y < h - 290; y += 40) { tick(R, y); L(c + 20, y + 4, R - 34, y + 4); }
      T('الجدول', c - 10, 130); let hr = 6; for (let y = 170; y < h - 280; y += 38) { T(ar(hr), c - 10, y, 16); L(m, y + 6, c - 40, y + 6); hr = hr % 12 + 1; }
      T('ملاحظات', R, h - 240); box(m, h - 224, w - 2 * m, 180);
    }
    if (tpl === 'week') {
      T('أسبوعي', R, 70, 34); const D = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'ملاحظات'], cols = w > h ? 4 : 2, rs = 8 / cols, bw = (w - 2 * m + 14) / cols, bh = (h - 130 + 14) / rs;
      D.forEach((d, i) => { const a = w - m - (i % cols + 1) * bw + 14, b = 92 + (i / cols | 0) * bh; box(a, b, bw - 14, bh - 14); T(d, a + bw - 28, b + 28, 18); rows(a + 14, a + bw - 28, b + 66, b + bh - 24, 32); });
    }
    if (tpl === 'month') {
      T('الشهر:', R, 70, 28); L(R - 270, 74, R - 90, 74); const D = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'], cw = (w - 2 * 30) / 7, top = 130, bot = w > h ? h - 40 : h - 260, rh = (bot - top) / 6;
      D.forEach((d, i) => T(d, w - 30 - (i + .5) * cw, 118, 15, 'center'));
      for (let i = 0; i <= 7; i++) L(30 + i * cw, top, 30 + i * cw, bot); for (let i = 0; i <= 6; i++) L(30, top + i * rh, w - 30, top + i * rh);
      if (h > w) { T('ملاحظات', R, bot + 40); rows(m, R, bot + 80, h - 40); }
    }
    if (tpl === 'book') {
      T('مراجعة كتاب', R, 76, 34);['الكتاب:', 'الكاتب:', 'بديته:', 'خلصته:'].forEach((t, i) => { T(t, R, 134 + i * 42, 18); L(w * .42, 138 + i * 42, R - 74, 138 + i * 42); });
      box(m, 104, w * .3, w * .3 * 1.3); T('صورة الكتاب', m + w * .15, 112 + w * .2, 15, 'center');
      for (let s = 0; s < 5; s++) { const cx = R - 100 - s * 44, cy = 318; x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 7.5 : 18; x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); } x.closePath(); x.stroke(); }
      T('تقييمي:', R, 325, 18);
      const y1 = 440, g = (h - y1 - 50) / 3;['عن شنو الكتاب', 'رايي فيه', 'اقتباسات عجبتني'].forEach((t, i) => { const y = y1 + i * g; T(t, R, y); rows(m, R, y + 42, y + g - 24); });
    }
  }

  // PDF pages
  const pdfs = new Map();
  async function pdf(b) {
    if (!pdfs.has(b)) pdfs.set(b, (async () => {
      await lib('pdf.min.js');
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
      return pdfjsLib.getDocument({ data: await (await Store.getBlob(b)).arrayBuffer(), isEvalSupported: false }).promise;
    })().catch(e => { pdfs.delete(b); throw e; }));
    return pdfs.get(b);
  }
  // draw part of a PDF page: rect is in page units, k is pixels per unit
  async function pdfDraw(p, k, rect = [0, 0, p.w, p.h]) {
    const pg = await (await pdf(p.pdf.b)).getPage(p.pdf.n + 1), v1 = pg.getViewport({ scale: 1 }), s = p.w / v1.width * k;
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round((rect[2] - rect[0]) * k)); c.height = Math.max(1, Math.round((rect[3] - rect[1]) * k));
    await pg.render({ canvasContext: c.getContext('2d'), viewport: pg.getViewport({ scale: s, offsetX: -rect[0] * k, offsetY: -rect[1] * k }) }).promise;
    return c;
  }
  async function pdfPages(b) {
    const d = await pdf(b), o = [];
    for (let n = 0; n < d.numPages; n++) { const v = (await d.getPage(n + 1)).getViewport({ scale: 1 }), land = v.width > v.height, w = land ? H0 : W0; o.push({ id: uid('p'), w, h: r2(w * v.height / v.width), pdf: { b, n } }); }
    return o;
  }

  // one page as a picture
  async function pageCanvas(p, items, k) {
    await fontsReady(items); await needImgs(items); await document.fonts.load('700 20px Tajawal', 'أ').catch(() => { });
    const c = document.createElement('canvas'); c.width = Math.round(p.w * k); c.height = Math.round(p.h * k);
    const x = c.getContext('2d'); x.scale(k, k);
    if (p.pdf) { x.fillStyle = '#fff'; x.fillRect(0, 0, p.w, p.h); x.drawImage(await pdfDraw(p, k), 0, 0, p.w, p.h); } else paper(x, p.t, p.w, p.h, p.c);
    drawItems(x, items || [], !p.pdf && isDark(p.c));
    return c;
  }
  const toBlob = (c, t = 'image/png', q) => new Promise(r => c.toBlob(r, t, q));

  // whole notebook to PDF: ink stays vector, and an untouched PDF keeps its own pages and links
  async function toPDF(item, load, step) {
    await lib('pdf-lib.min.js');
    const P = PDFLib, src = new Map(), one = item.pages[0]?.pdf?.b, open = async b => { if (!src.has(b)) src.set(b, await P.PDFDocument.load(await (await Store.getBlob(b)).arrayBuffer(), { ignoreEncryption: true })); return src.get(b); };
    let out;
    const whole = one && item.pages.every((p, i) => p.pdf?.b === one && p.pdf.n === i) && (await open(one)).getPageCount() === item.pages.length;
    out = whole ? await open(one) : await P.PDFDocument.create();
    out.setTitle(item.title);
    const rgb = c => { const n = parseInt(c.slice(1), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
    const bg = new Map(), im = new Map(), N = P.PDFNumber.of, cm = (...a) => P.concatTransformationMatrix(...a.map(v => N(v)));
    for (let i = 0; i < item.pages.length; i++) {
      step?.(i + 1, item.pages.length);
      const p = item.pages[i], items = (await load(p))?.items || [];
      let pg, M;
      if (p.pdf) {
        pg = whole ? out.getPage(i) : out.addPage((await out.copyPages(await open(p.pdf.b), [p.pdf.n]))[0]);
        const jp = await (await pdf(p.pdf.b)).getPage(p.pdf.n + 1), [a, b, c, d, e, f] = jp.getViewport({ scale: p.w / jp.getViewport({ scale: 1 }).width }).transform, q = a * d - b * c;
        M = [d / q, -b / q, -c / q, a / q, (c * f - d * e) / q, (b * e - a * f) / q];
      } else {
        pg = out.addPage([p.w * .75, p.h * .75]); M = [.75, 0, 0, -.75, 0, p.h * .75];
        const key = [p.t, p.c, p.w, p.h].join();
        if (!bg.has(key)) { const c = await pageCanvas(p, [], p.t === 'blank' ? .1 : 2.2); bg.set(key, await out.embedPng(await (await toBlob(c)).arrayBuffer())); }
        pg.drawImage(bg.get(key), { x: 0, y: 0, width: p.w * .75, height: p.h * .75 });
      }
      if (!items.length) continue;
      const dark = !p.pdf && isDark(p.c), ops = [P.pushGraphicsState(), cm(...M)], gs = {};
      const G = (n, o) => gs[n] ||= pg.node.newExtGState(n, out.context.obj({ Type: 'ExtGState', ...o }));
      const picture = (ref, x, y, w, h, r = 0) => { const c = Math.cos(r), s = Math.sin(r), cx = x + w / 2, cy = y + h / 2; ops.push(P.pushGraphicsState(), cm(c, s, -s, c, cx, cy), cm(w, 0, 0, -h, -w / 2, h / 2), P.drawObject(pg.node.newXObject('Im', ref)), P.popGraphicsState()); };
      for (const it of [...items.filter(i => i.k === 'h'), ...items.filter(i => i.k !== 'h')]) {
        if (it.t === 's') {
          ops.push(P.pushGraphicsState(), P.setLineCap(1), P.setLineJoin(1), P.setLineWidth(it.w), P.setStrokingRgbColor(...rgb(it.c)), P.setFillingRgbColor(...rgb(it.c)));
          if (it.k === 'h') ops.push(P.setGraphicsState(dark ? G('GhD', { CA: .35, ca: .35 }) : G('GhL', { BM: 'Multiply' })));
          if (it.k === 'p') ops.push(P.setGraphicsState(G('Gp', { CA: .72, ca: .72 })));
          const draw = () => { let q = [0, 0]; for (const c of cmds(it)) { if (c[0] === 'M') ops.push(P.moveTo(c[1], c[2])); else if (c[0] === 'L') ops.push(P.lineTo(c[1], c[2])); else if (c[0] === 'Z') { ops.push(P.closePath()); continue; } else ops.push(P.appendBezierCurve(q[0] + 2 / 3 * (c[1] - q[0]), q[1] + 2 / 3 * (c[2] - q[1]), c[3] + 2 / 3 * (c[1] - c[3]), c[4] + 2 / 3 * (c[2] - c[4]), c[3], c[4])); q = c.slice(-2); } };
          if (it.fl) { ops.push(P.pushGraphicsState(), P.setGraphicsState(G('Gf', { ca: .22 }))); draw(); ops.push(P.fill(), P.popGraphicsState()); }
          draw(); ops.push(fills(it) ? P.fill() : P.stroke(), P.popGraphicsState());
        } else if (it.t === 't' || it.t === 'r') {
          await fontsReady([it]);
          const k = 3, [x0, y0, x1, y1] = box(it), c = document.createElement('canvas'); c.width = Math.ceil((x1 - x0 + 20) * k); c.height = Math.ceil((y1 - y0 + 20) * k);
          const x = c.getContext('2d'); x.scale(k, k); x.translate(10 - x0, 10 - y0); drawItem(x, it);
          picture((await out.embedPng(await (await toBlob(c)).arrayBuffer())).ref, x0 - 10, y0 - 10, c.width / k, c.height / k);
        } else {
          try {
            if (!im.has(it.b)) { const b = await Store.getBlob(it.b); let e; if (/png|jpeg/.test(b.type)) e = await (b.type === 'image/png' ? out.embedPng(await b.arrayBuffer()) : out.embedJpg(await b.arrayBuffer())); else { await needImgs([it]); const g = img(it.b), c = document.createElement('canvas'); c.width = g.naturalWidth; c.height = g.naturalHeight; c.getContext('2d').drawImage(g, 0, 0); e = await out.embedPng(await (await toBlob(c)).arrayBuffer()); } im.set(it.b, e.ref); }
            picture(im.get(it.b), it.x, it.y, it.w, it.h, it.r);
          } catch { }
        }
      }
      ops.push(P.popGraphicsState());
      pg.pushOperators(...ops);
      if (i % 4 === 3) await new Promise(r => setTimeout(r));
    }
    return new Blob([await out.save()], { type: 'application/pdf' });
  }

  // pictures she brings in: keep transparency, cap the size
  async function shrink(file, max = 2000) {
    const u = URL.createObjectURL(file), i = new Image();
    try { await new Promise((ok, no) => { i.onload = ok; i.onerror = no; i.src = u; }); } finally { setTimeout(() => URL.revokeObjectURL(u), 1000); }
    const k = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight)), w = Math.round(i.naturalWidth * k), h = Math.round(i.naturalHeight * k);
    if (k === 1 && /png|jpeg|webp/.test(file.type) && file.size < 3e6) return { blob: file, w, h };
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(i, 0, 0, w, h);
    return { blob: await toBlob(c, /png|webp|gif/.test(file.type) ? 'image/png' : 'image/jpeg', .88), w, h };
  }

  // stroke tools
  function near(it, x, y, r) {
    const b = box(it); if (x < b[0] - r || y < b[1] - r || x > b[2] + r || y > b[3] + r) return false;
    if (it.t !== 's') return true;
    const n = stride(it.k), q = (r + it.w / 2) ** 2; let px = it.p[0], py = it.p[1];
    for (let i = 0; i < it.p.length; i += n) {
      const cx = it.p[i], cy = it.p[i + 1], dx = cx - px, dy = cy - py, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / l)) : 0;
      if ((px + t * dx - x) ** 2 + (py + t * dy - y) ** 2 <= q) return true;
      px = cx; py = cy;
    }
    return false;
  }
  function cut(it, x, y, r) { // rub out only the touched part
    const n = stride(it.k), P = pts(it), D = [P[0]], q = (r + it.w / 2) ** 2;
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], m = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3); for (let j = 1; j <= m; j++) D.push(a.map((v, c) => r2(v + (b[c] - v) * j / m))); }
    const o = []; let run = [];
    for (const p of D) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 <= q) { if (run.length > 1) o.push(run); run = []; } else run.push(p);
    if (run.length > 1) o.push(run);
    return o.map(R => ({ ...it, id: uid('s'), fl: 0, p: R.flatMap(p => p.slice(0, n)) }));
  }
  function inside(it, poly) {
    const inP = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if (b > y !== e > y && x < (d - a) * (y - b) / (e - b) + a) c = !c; } return c; };
    if (it.t === 's') { const n = stride(it.k); let k = 0, t = 0; for (let i = 0; i < it.p.length; i += n) { t++; if (inP(it.p[i], it.p[i + 1])) k++; } return k / t > .5; }
    const b = box(it); return inP((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
  }
  function move(it, f) { // f: {dx,dy,k,ox,oy,a}: scale k and turn a about (ox,oy), then shift
    const c = Math.cos(f.a || 0) * f.k, s = Math.sin(f.a || 0) * f.k, m = (x, y) => [r2((x - f.ox) * c - (y - f.oy) * s + f.ox + f.dx), r2((x - f.ox) * s + (y - f.oy) * c + f.oy + f.dy)];
    if (it.t === 's') { const n = stride(it.k), p = it.p.slice(); for (let i = 0; i < p.length; i += n) [p[i], p[i + 1]] = m(p[i], p[i + 1]); return { ...it, p, w: r2(it.w * f.k) }; }
    if (it.t === 'r') return { ...it, x: r2((it.x - f.ox) * f.k + f.ox + f.dx), y: r2((it.y - f.oy) * f.k + f.oy + f.dy), w: r2(it.w * f.k), z: Math.round((it.z || 1) * f.k * 1000) / 1000 };
    if (it.t === 'i') { const [x, y] = m(it.x + it.w / 2, it.y + it.h / 2), w = it.w * f.k, h = it.h * f.k; return { ...it, x: r2(x - w / 2), y: r2(y - h / 2), w: r2(w), h: r2(h), r: (it.r || 0) + (f.a || 0) }; }
    const [x, y] = [(it.x - f.ox) * f.k + f.ox + f.dx, (it.y - f.oy) * f.k + f.oy + f.dy]; return { ...it, x: r2(x), y: r2(y), w: r2(it.w * f.k), s: r2(it.s * f.k) };
  }
  const ellipse = (a, b, c, d) => { const o = [], cx = (a + c) / 2, cy = (b + d) / 2; for (let i = 0; i <= 64; i++) o.push([cx + (c - a) / 2 * Math.cos(i * Math.PI / 32), cy + (d - b) / 2 * Math.sin(i * Math.PI / 32)]); return o; };
  function shape(kind, a, b, c, d) {
    if (kind === 'line') return [[a, b], [c, d]];
    if (kind === 'rect') return [[a, b], [c, b], [c, d], [a, d], [a, b]];
    if (kind === 'ell') return ellipse(a, b, c, d);
    if (kind === 'tri') return [[(a + c) / 2, b], [c, d], [a, d], [(a + c) / 2, b]];
    const l = Math.hypot(c - a, d - b) || 1, h = Math.min(26, l * .3), t = Math.atan2(d - b, c - a), e = s => [c - h * Math.cos(t + s), d - h * Math.sin(t + s)];
    return [[a, b], [c, d], e(.45), [c, d], e(-.45)];
  }
  function simplify(P, e) {
    if (P.length < 3) return P;
    const [a, b] = [P[0], P[P.length - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); let m = 0, k = 0;
    for (let i = 1; i < P.length - 1; i++) { const d = l < .01 ? Math.hypot(P[i][0] - a[0], P[i][1] - a[1]) : Math.abs((b[0] - a[0]) * (a[1] - P[i][1]) - (a[0] - P[i][0]) * (b[1] - a[1])) / l; if (d > m) { m = d; k = i; } }
    return m > e ? [...simplify(P.slice(0, k + 1), e).slice(0, -1), ...simplify(P.slice(k), e)] : [a, b];
  }
  function guess(P) { // a held stroke becomes a clean shape
    let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    if (len < 40) return null;
    const a = P[0], b = P[P.length - 1], xs = P.map(p => p[0]), ys = P.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), dg = Math.hypot(x1 - x0, y1 - y0);
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > dg * .3) { const s = simplify(P, len * .07); return s.length === 2 ? [a.slice(0, 2), b.slice(0, 2)] : null; }
    let err = 0; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2 || 1, ry = (y1 - y0) / 2 || 1;
    for (const p of P) err += Math.abs(Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry) - 1);
    if (err / P.length < .085) return ellipse(x0, y0, x1, y1);
    const far = P.reduce((m, p, i) => Math.hypot(p[0] - a[0], p[1] - a[1]) > Math.hypot(P[m][0] - a[0], P[m][1] - a[1]) ? i : m, 0);
    let c = [...simplify(P.slice(0, far + 1), dg * .1).slice(0, -1), ...simplify(P.slice(far), dg * .1).slice(0, -1)].map(p => p.slice(0, 2));
    c = c.filter((p, i) => { const q = c[(i + c.length - 1) % c.length], n = c[(i + 1) % c.length], t = Math.abs(Math.atan2(p[1] - q[1], p[0] - q[0]) - Math.atan2(n[1] - p[1], n[0] - p[0])) % (2 * Math.PI); return Math.min(t, 2 * Math.PI - t) > .45; });
    if (c.length === 3) return [...c, c[0]];
    if (c.length === 4) { const sq = c.every((p, i) => { const n = c[(i + 1) % 4], t = Math.abs(Math.atan2(n[1] - p[1], n[0] - p[0])) % (Math.PI / 2); return Math.min(t, Math.PI / 2 - t) < .25; }); return sq ? shape('rect', x0, y0, x1, y1) : [...c, c[0]]; }
    return ellipse(x0, y0, x1, y1);
  }

  return { rlay, rclean, rcss, W0, H0, r2, stride, pts, FONTS, PAPERS, TPL, LH, fontOf, isAr, isDark, lines, fontsReady, box, boxOf, img, drawItem, drawItems, paper, pdf, pdfDraw, pdfPages, pageCanvas, toBlob, toPDF, shrink, near, cut, inside, move, shape, guess };
})();

// Covers
const COVERS = ['#e88ca3', '#f2a98a', '#f0cf72', '#a9c79c', '#8fcfc0', '#93bfe0', '#b7a3d9', '#e9dfe5', '#a83f63', '#7a3b5e', '#3f6652', '#33456e'];
const svgPat = (s, w, h) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${s}</svg>`)}")`;
const BOOKS = (() => { let s = '', x = 4; [[14, 60], [10, 72], [18, 52], [12, 66], [9, 78], [16, 58], [11, 70], [20, 48], [12, 64], [10, 74], [15, 56]].forEach(([w, h], i) => { s += `<rect x='${x}' y='${96 - h}' width='${w}' height='${h}' rx='1.500'/><path d='M${x} ${104 - h}h${w}M${x} ${88}h${w}'/>`; x += w + (i === 4 ? 9 : 2); }); return `<g fill='none' stroke='#fff' stroke-width='1.800' opacity='.85'>${s}<path d='M0 97h200'/></g>`; })();
const PATS = {
  plain: ['سادة', 'linear-gradient(115deg,#ffffff2e,#fff0 45%)', 'auto'],
  stripe: ['مقلم', 'repeating-linear-gradient(90deg,#ffffff59 0 9px,#fff0 9px 22px)', 'auto'],
  check: ['كاروهات', 'repeating-linear-gradient(0deg,#ffffff4d 0 12px,#fff0 12px 24px),repeating-linear-gradient(90deg,#ffffff4d 0 12px,#fff0 12px 24px)', 'auto'],
  dots: ['منقط', 'radial-gradient(#ffffffb0 3px,#fff0 3.600px)', '18px 18px'],
  flower: ['ورود', svgPat("<g fill='#fff' opacity='.78'><g id='f'><circle cx='16' cy='9' r='5'/><circle cx='23' cy='14' r='5'/><circle cx='20' cy='22' r='5'/><circle cx='12' cy='22' r='5'/><circle cx='9' cy='14' r='5'/></g><g transform='translate(28 28) scale(.7)'><circle cx='16' cy='9' r='5'/><circle cx='23' cy='14' r='5'/><circle cx='20' cy='22' r='5'/><circle cx='12' cy='22' r='5'/><circle cx='9' cy='14' r='5'/></g></g><g fill='#e7a92f'><circle cx='16' cy='16' r='3.600'/><circle cx='39.200' cy='39.200' r='2.500'/></g>", 56, 56), '56px 56px'],
  star: ['نجوم', svgPat("<path fill='#fff' opacity='.8' d='M14 4l2.600 6.600L23 14l-6.400 3.400L14 24l-2.600-6.600L5 14l6.400-3.400zM36 28l1.600 4.400L42 34l-4.400 1.600L36 40l-1.600-4.400L30 34l4.400-1.600z'/><circle cx='36' cy='10' r='1.600' fill='#fff'/><circle cx='14' cy='38' r='1.600' fill='#fff'/>", 48, 48), '48px 48px'],
  wave: ['موج', svgPat("<path d='M0 14c9 0 9-8 20-8s11 8 20 8' fill='none' stroke='#fff' stroke-width='3' opacity='.65'/>", 40, 20), '40px 20px'],
  shelf: ['رف كتب', svgPat(BOOKS, 178, 100), '80% auto', '22% 93%', 'no-repeat']
};
const patCSS = c => { const p = PATS[c.p] || PATS.plain; return `--c:${c.c};--pat:${p[1]};--ps:${p[2]};--pp:${p[3] || '0 0'};--pr:${p[4] || 'repeat'}`; };
function coverEl(it) {
  const c = it.cover, d = el('div', { class: 'cover' + (c.img ? ' img' : ''), style: patCSS(c) });
  if (c.img) { d.style.setProperty('--pat', 'none'); Store.blobURL(c.img).then(u => d.style.setProperty('--pat', `url("${u}")`), () => { }); }
  if (!c.nl) d.append(el('div', { class: 'plate' }, el('span', { dir: 'auto' }, it.title)));
  return d;
}
