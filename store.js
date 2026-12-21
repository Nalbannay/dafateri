// Everything is saved on the device first (IndexedDB). When the page runs as a Claude artifact it is
// also copied to the owner's private database, so the same library opens on every device she signs in on.
// Records: items, folders, stickers (small) | content (a page's ink, or a document's text) | blobs (files).
// Every record has u, the time of its last change; the newer one wins.
'use strict';
const Store = (() => {
  const COLS = ['items', 'folders', 'stickers'];
  const S = { items: new Map(), folders: new Map(), stickers: new Map(), cloud: 'off', note: '' };
  const subs = new Set(), emit = w => subs.forEach(f => f(w));
  let idb = null; const mem = { meta: new Map(), content: new Map(), blobs: new Map(), dirty: new Map() };
  const rq = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const st = (s, m) => idb.transaction(s, m).objectStore(s);
  const get = (s, k) => idb ? rq(st(s, 'readonly').get(k)) : Promise.resolve(mem[s].get(k));
  const set = async (s, k, v) => { if (!idb) return void mem[s].set(k, v); await rq(st(s, 'readwrite').put(v, k)); };
  const del = async (s, k) => { if (!idb) return void mem[s].delete(k); await rq(st(s, 'readwrite').delete(k)); };
  const all = async s => idb ? Promise.all([rq(st(s, 'readonly').getAllKeys()), rq(st(s, 'readonly').getAll())]).then(([k, v]) => k.map((x, i) => [x, v[i]])) : [...mem[s]];
  const stamp = prev => Math.max(Date.now(), (prev || 0) + 1);
  const oops = e => { S.note = e?.name === 'QuotaExceededError' ? 'مساحة الجهاز ممتلئة، والتعديلات الجديدة ما تنحفظ. فضّي شوي مساحة.' : 'ما انحفظ آخر تعديل على الجهاز.'; emit('sync'); };

  async function init() {
    try {
      const r = indexedDB.open('dafateri', 1);
      r.onupgradeneeded = () => ['meta', 'content', 'blobs', 'dirty'].forEach(n => r.result.createObjectStore(n));
      idb = await Promise.race([rq(r), new Promise((_, no) => setTimeout(() => no(Error('slow')), 6000))]);
    } catch { idb = null; S.memory = true; }
    for (const [k, v] of await all('meta')) S[k.split('/')[0]]?.set(v.id, v);
    try { navigator.storage?.persist?.(); } catch { }
    connect();
  }

  // small records
  function put(col, o) {
    o = { ...o, u: stamp(S[col].get(o.id)?.u) };
    S[col].set(o.id, o);
    set('meta', col + '/' + o.id, o).catch(oops);
    mark(col + '/' + o.id);
    emit(col);
    return o;
  }
  // page ink and document text
  async function getContent(cid, need) {
    const l = await get('content', cid);
    if (l && l.u >= (need || 0)) return l;
    if (!need && !l) return null;
    if (await ready) {
      try {
        const s = await db.doc('content/' + cid).get();
        if (s.exists && (!l || s.data().u > l.u)) {
          const v = s.data(), z = v.a ? await (await fetch('/_blob/' + v.a)).text() : v.z;
          const rec = { u: v.u, d: await unpack(z) };
          await set('content', cid, rec);
          return rec;
        }
      } catch (e) { if (!l) throw e; }
    }
    if (l) return l;
    throw Error('missing');
  }
  async function putContent(cid, d, prev) {
    const rec = { u: stamp(prev), d };
    await set('content', cid, rec).catch(oops);
    mark('content/' + cid);
    return rec.u;
  }
  async function pack(d) {
    const j = JSON.stringify(d);
    if (!self.CompressionStream || j.length < 2000) return 'j' + j;
    const b = new Uint8Array(await new Response(new Blob([j]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return 'g' + btoa(s);
  }
  async function unpack(z) {
    if (z[0] === 'j') return JSON.parse(z.slice(1));
    const b = Uint8Array.from(atob(z.slice(1)), c => c.charCodeAt(0));
    return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  }

  // files
  async function addBlob(blob, type = blob.type) {
    const id = uid('b');
    await set('blobs', id, { type, buf: await blob.arrayBuffer() });
    mark('blobs/' + id);
    return id;
  }
  const urls = new Map(), coming = new Map();
  async function getBlob(id) {
    const l = await get('blobs', id);
    if (l) return new Blob([l.buf], { type: l.type });
    if (coming.has(id)) return coming.get(id);
    const p = (async () => {
      if (!await ready) throw Error('missing');
      const s = await db.doc('blobs/' + id).get();
      if (!s.exists) throw Error('missing');
      const r = await fetch('/_blob/' + s.data().a);
      if (!r.ok) throw Error('missing');
      const buf = await r.arrayBuffer(), type = s.data().type;
      await set('blobs', id, { type, buf }).catch(oops);
      return new Blob([buf], { type });
    })().finally(() => coming.delete(id));
    coming.set(id, p);
    return p;
  }
  const blobURL = async id => { if (!urls.has(id)) urls.set(id, URL.createObjectURL(await getBlob(id))); return urls.get(id); };

  async function purge(item) {
    const keep = new Set(); for (const i of S.items.values()) if (i.id !== item.id && !i.gone) { i.pages?.forEach(p => p.pdf && keep.add(p.pdf.b)); keep.add(i.cover?.img); keep.add(i.blob); }
    const bs = new Set([item.cover?.img, item.blob, ...(item.pages || []).map(p => p.pdf?.b)].filter(b => b && !keep.has(b)));
    for (const c of item.kind === 'doc' ? [item.id] : (item.pages || []).map(p => p.id)) { await del('content', c); mark('-content/' + c); }
    for (const b of bs) { await del('blobs', b); mark('-blobs/' + b); }
    put('items', { id: item.id, gone: 1 });
  }

  const drop = async cid => { await del('content', cid).catch(() => { }); mark('-content/' + cid); };
  async function restore(j, blob) { // from a backup file: never replaces something newer
    let n = 0;
    for (const [id, type] of Object.entries(j.blobs || {})) if (!await get('blobs', id)) { const b = await blob(id); if (b) { await set('blobs', id, { type, buf: b }); mark('blobs/' + id); } }
    for (const [id, r] of Object.entries(j.content || {})) { const l = await get('content', id); if (!l || l.u < r.u) { await set('content', id, r); mark('content/' + id); } }
    for (const col of COLS) for (const o of j[col] || []) { const l = S[col].get(o.id); if (!l || l.gone || l.u < o.u) { put(col, o); if (col === 'items') n++; } }
    return n;
  }

  // the private copy
  let db = null, assets = null, okReady; const ready = new Promise(r => okReady = r);
  let busy = false, again = 0;
  async function mark(path) { await set('dirty', path, 1).catch(() => { }); if (db) kick(400); }
  function kick(ms) { clearTimeout(again); again = setTimeout(push, ms); }
  async function connect() {
    const use = window.claude?.use;
    if (!use) return okReady(false);
    S.cloud = 'wait'; emit('sync');
    setTimeout(() => { if (S.cloud === 'wait') { S.cloud = 'slow'; emit('sync'); emit('items'); } }, 9000);
    use('downloads').then(d => caps.downloads = d, () => { });
    try { [db, assets] = await Promise.all([use('db'), use('assets')]); } catch { }
    if (!db || !assets) { db = null; S.cloud = 'none'; okReady(false); emit('sync'); return; }
    let left = COLS.length;
    const slow = setTimeout(() => { if (left > 0) { S.cloud = 'slow'; emit('sync'); } }, 10000);
    for (const col of COLS) {
      let first = true;
      db.collection(col).onSnapshot(async q => {
        let n = 0;
        for (const c of q.docChanges()) {
          if (c.type === 'removed' || c.doc.metadata.hasPendingWrites) continue;
          const v = JSON.parse(JSON.stringify(c.doc.data())), l = S[col].get(v.id);
          if (!l || v.u > l.u) { S[col].set(v.id, v); n++; set('meta', col + '/' + v.id, v).catch(oops); }
        }
        if (first && !q.metadata.fromCache) { first = false; if (!--left) { clearTimeout(slow); S.cloud = 'on'; emit('sync'); kick(50); } }
        if (n) emit(col);
      }, () => { clearTimeout(slow); S.cloud = 'lost'; emit('sync'); });
    }
    okReady(true);
  }
  const pend = async () => { try { return (await all('dirty')).length; } catch { return 0; } };
  async function push() {
    if (busy || !db || S.cloud === 'lost') return;
    busy = true;
    try {
      const rank = k => k.startsWith('blobs') ? 0 : k.startsWith('content') ? 1 : k[0] === '-' ? 3 : 2;
      for (const [k] of (await all('dirty')).sort((a, b) => rank(a[0]) - rank(b[0]))) {
        const [col, id] = k.replace(/^-/, '').split('/');
        try {
          let same = true;
          if (k[0] === '-') {
            if (col === 'blobs') { const s = await db.doc(col + '/' + id).get(); if (s.exists) await assets.delete(s.data().a); }
            await db.doc(col + '/' + id).delete();
          } else if (col === 'blobs') {
            const b = await get('blobs', id);
            if (b) {
              if (b.buf.byteLength > 32e6) { S.note = 'فيه ملف أكبر من ٣٢ ميجا، محفوظ على هالجهاز بس.'; emit('sync'); }
              else { const r = await assets.upload(new Blob([b.buf], { type: b.type }), { type: b.type }); await db.doc(k).set({ a: r.id, type: b.type }); }
            }
          } else if (col === 'content') {
            const c = await get('content', id);
            if (c) {
              const z = await pack(c.d), old = await db.doc(k).get(), o = old.exists && old.data();
              if (!o || o.u < c.u) {
                if (z.length < 230000) await db.doc(k).set({ u: c.u, z });
                else { const r = await assets.upload(new Blob([z], { type: 'text/plain' }), { type: 'text/plain' }); await db.doc(k).set({ u: c.u, a: r.id }); }
                if (o?.a) assets.delete(o.a).catch(() => { });
              }
              same = (await get('content', id))?.u === c.u;
            }
          } else {
            const o = S[col].get(id);
            if (o) { await db.doc(k).set(JSON.parse(JSON.stringify(o))); same = S[col].get(id).u === o.u; }
          }
          if (same) await del('dirty', k); else kick(600);
        } catch (e) {
          if (/^(unsupported_type|too_large|invalid_request)$/.test(e?.code)) { await del('dirty', k); toast(`هالملف محفوظ على هالجهاز بس، ونسخته ما تنرفع لحسابج. ${e.message || ''}`, 7000); continue; }
          if (e?.code === 'invalid_argument') { db = null; S.cloud = 'none'; emit('sync'); break; }
          if (e?.code === 'quota_exceeded' || e?.code === 'quota_or_state') { S.note = 'مساحة النسخة السحابية امتلت. دفاترج الجديدة محفوظة على هالجهاز بس.'; emit('sync'); break; }
          if (e?.code === 'revoked' || e?.code === 'not_granted') { S.cloud = 'lost'; emit('sync'); break; }
          kick(e?.code === 'resource_exhausted' || e?.code === 'rate_limited' ? 8000 : 5000);
          break;
        }
      }
    } finally { busy = false; emit('sync'); }
  }
  addEventListener('online', () => kick(500));

  return { S, init, put, getContent, putContent, addBlob, getBlob, blobURL, purge, drop, restore, pend, on: f => subs.add(f), rawAll: all, rawSet: set, mark, reload: () => emit('items') };
})();
