// Offline-Test der Loesch-Schleife gegen ein simuliertes TikTok.
//   node tests/loop.test.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'inject', 'unrepost.js'), 'utf8');

function makeEnv({ items = 50, failId = null, rateLimitOnce = false, listLimitAtPage = -1 } = {}) {
  let store = Array.from({ length: items }, (_, i) => ({ id: String(1000 + i), desc: 'v' + i, author: { uniqueId: 'a' + i } }));
  let deletes = 0, limited = false, listCalls = 0, listLimited = false, inFlight = 0, maxInFlight = 0;
  const fetch = async (url, opts = {}) => {
    const u = new URL(url, 'https://www.tiktok.com');
    const json = (o, status = 200) => ({ status, text: async () => JSON.stringify(o) });
    if (u.pathname === '/api/repost/item_list/') {
      if (listCalls++ === listLimitAtPage && !listLimited) { listLimited = true; return { status: 200, text: async () => '' }; }
      const cursor = Number(u.searchParams.get('cursor'));
      const page = store.slice(cursor, cursor + 8);   // TikTok liefert 8 statt 30
      return json({ itemList: page, hasMore: cursor + 8 < store.length, cursor: String(cursor + 8), statusCode: 0 });
    }
    if (u.pathname === '/tiktok/v1/upvote/delete' && opts.method === 'POST') {
      const id = u.searchParams.get('item_id');
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));   // Netzwerk-Latenz simulieren
      inFlight--;
      if (rateLimitOnce && !limited) { limited = true; return { status: 429, text: async () => '' }; }
      if (id === failId) return json({ status_code: 8, status_msg: 'nope' });
      deletes++;
      store = store.filter((x) => x.id !== id);
      return json({ delete_result: { delete_video_status: 1, sync_delete_video: true }, extra: {} });
    }
    throw new Error('unerwartete URL ' + url);
  };
  const document = {
    getElementById: (id) => id === '__UNIVERSAL_DATA_FOR_REHYDRATION__'
      ? { textContent: JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.app-context': { user: { secUid: 'SEC', uniqueId: 'tester' } } } }) }
      : null,
    addEventListener() {}, body: null,
  };
  const window = {};
  window.top = window; window.self = window;
  const ctx = { window, document, fetch, confirm: () => true, setInterval() {}, setTimeout, console };
  new Function(...Object.keys(ctx), src)(...Object.values(ctx));
  const api = window.unrepost;
  Object.assign(api.cfg, { delayMin: 0, delayMax: 1, backoffMs: 5, maxBackoffMs: 20, turboPagePauseMs: 0 });
  return { api, state: () => ({ left: store.length, deletes }), maxInFlight: () => maxInFlight };
}

(async () => {
  // 1) Alles wird entfernt, ueber mehrere Seiten
  let e = makeEnv({ items: 50 });
  await e.api.removeAll();
  assert.deepStrictEqual(e.state(), { left: 0, deletes: 50 });
  console.log('ok  50 Reposts ueber 7 Seiten entfernt');

  // 2) Ein dauerhaft fehlschlagender Eintrag blockiert die Schleife nicht
  e = makeEnv({ items: 20, failId: '1003' });
  await e.api.removeAll();
  assert.deepStrictEqual(e.state(), { left: 1, deletes: 19 });
  console.log('ok  Fehler-Eintrag uebersprungen, Rest entfernt, keine Endlosschleife');

  // 3) Rate-Limit (HTTP 429 mit leerer Antwort) -> Pause + Wiederholung
  e = makeEnv({ items: 10, rateLimitOnce: true });
  await e.api.removeAll();
  assert.deepStrictEqual(e.state(), { left: 0, deletes: 10 });
  console.log('ok  Rate-Limit abgewartet und fortgesetzt');

  // 4) listAll ueber alle Seiten (intern von removeAll genutzt, auch im Status-Check)
  e = makeEnv({ items: 37 });
  const ids = await e.api.listAll();
  assert.strictEqual(ids.length, 37);
  console.log('ok  listAll: 37');

  // 5) Leere Antwort mitten im Auflisten (TikTok-Rate-Limit) -> warten, weiter
  e = makeEnv({ items: 60, listLimitAtPage: 3 });
  const ids2 = await e.api.listAll();
  assert.strictEqual(ids2.length, 60);
  console.log('ok  listAll uebersteht leere Antwort (Rate-Limit)');

  // 6) Turbo: Eintraege einer Seite laufen parallel (8 gleichzeitig)
  e = makeEnv({ items: 40 });
  await e.api.removeAll();
  assert.deepStrictEqual(e.state(), { left: 0, deletes: 40 });
  assert.strictEqual(e.maxInFlight(), 8);
  console.log('ok  Turbo: 8 Loeschungen gleichzeitig');

  // 7) Normalmodus: strikt nacheinander
  e = makeEnv({ items: 12 });
  e.api.cfg.turbo = false;
  await e.api.removeAll();
  assert.deepStrictEqual(e.state(), { left: 0, deletes: 12 });
  assert.strictEqual(e.maxInFlight(), 1);
  console.log('ok  Normal: eine Loeschung zur Zeit');

  // 8) Drosselung beim Loeschlauf (Liste leer) -> warten, dann automatisch weiter
  e = makeEnv({ items: 16, listLimitAtPage: 0 });
  await e.api.removeAll();
  assert.deepStrictEqual(e.state(), { left: 0, deletes: 16 });
  console.log('ok  Loeschlauf wartet Drosselung ab und macht weiter');
})().catch((err) => { console.error('FEHLER', err); process.exit(1); });
