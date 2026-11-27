// Offline-Test der Loesch-Schleife gegen ein simuliertes TikTok.
//   node tests/loop.test.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '..', 'inject', 'unrepost.js'), 'utf8');

function makeEnv({ items = 50, failId = null, rateLimitOnce = false, listLimitAtPage = -1,
                  deleteRateHits = 0, ghostFetches = 0 } = {}) {
  let store = Array.from({ length: items }, (_, i) => ({ id: String(1000 + i), desc: 'v' + i, author: { uniqueId: 'a' + i } }));
  let deletes = 0, deleteCalls = 0, doubleDeletes = 0, limited = false, listCalls = 0, listLimited = false, inFlight = 0, maxInFlight = 0;
  let ghosts = [];   // {item, expire}: schon geloescht, von TikTok aber noch kurz gelistet
  const fetch = async (url, opts = {}) => {
    const u = new URL(url, 'https://www.tiktok.com');
    const json = (o, status = 200) => ({ status, text: async () => JSON.stringify(o) });
    if (u.pathname === '/api/repost/item_list/') {
      const call = listCalls++;
      if (call === listLimitAtPage && !listLimited) { listLimited = true; return { status: 200, text: async () => '' }; }
      ghosts = ghosts.filter((g) => g.expire > call);
      const items = [...ghosts.map((g) => g.item), ...store];   // Geister vorneweg (TikTok-Verzoegerung)
      const cursor = Number(u.searchParams.get('cursor'));
      const page = items.slice(cursor, cursor + 8);
      return json({ itemList: page, hasMore: cursor + 8 < items.length, cursor: String(cursor + 8), statusCode: 0 });
    }
    if (u.pathname === '/tiktok/v1/upvote/delete' && opts.method === 'POST') {
      const id = u.searchParams.get('item_id');
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));   // Netzwerk-Latenz simulieren
      inFlight--;
      if (rateLimitOnce && !limited) { limited = true; return { status: 429, text: async () => '' }; }
      if (deleteCalls++ < deleteRateHits) return { status: 429, text: async () => '' };  // erste K Loeschungen gedrosselt
      if (id === failId) return json({ status_code: 8, status_msg: 'nope' });
      const item = store.find((x) => x.id === id);
      if (!item) { doubleDeletes++; return json({ status_code: 8, status_msg: 'schon weg' }); }  // Doppel-Loeschung!
      deletes++;
      store = store.filter((x) => x.id !== id);
      if (ghostFetches > 0) ghosts.push({ item, expire: listCalls + ghostFetches });   // noch N Fetches sichtbar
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
  Object.assign(api.cfg, { delayMin: 0, delayMax: 1, backoffMs: 5, maxBackoffMs: 20, turboPagePauseMs: 0, consistencyWaitMs: 2, maxStalls: 4 });
  return { api, state: () => ({ left: store.length, deletes }), maxInFlight: () => maxInFlight, doubleDeletes: () => doubleDeletes };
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

  // 9) Geloeschte Eintraege bleiben noch 2 Abrufe sichtbar (TikTok hinkt nach)
  //    -> jeder nur EINMAL geloescht, keine Doppel-Loeschung, sauberes Ende
  e = makeEnv({ items: 24, ghostFetches: 2 });
  await e.api.removeAll();
  assert.deepStrictEqual(e.state(), { left: 0, deletes: 24 });
  assert.strictEqual(e.doubleDeletes(), 0);
  console.log('ok  Nachhinkende Liste: jeder genau einmal, kein Doppel-Loeschen');

  // 10) Erste 20 Loeschungen gedrosselt (429) -> Wiederholung + adaptives Tempo, am Ende alles weg
  e = makeEnv({ items: 30, deleteRateHits: 20 });
  await e.api.removeAll();
  assert.deepStrictEqual(e.state(), { left: 0, deletes: 30 });
  console.log('ok  Loesch-Drosselung: Wiederholung bis alles entfernt');
})().catch((err) => { console.error('FEHLER', err); process.exit(1); });
