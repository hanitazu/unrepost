// unrepost – Panel, das in tiktok.com eingeblendet wird.
// Laeuft im Kontext der TikTok-Seite: Anfragen gehen mit deiner Sitzung raus, und TikToks
// eigene Sicherheits-SDK signiert sie wie bei normalen Klicks. Keine Zugangsdaten im Code.
(() => {
  'use strict';
  if (window.top !== window.self || window.__unrepost) return;
  window.__unrepost = true;

  // ---- Konfiguration --------------------------------------------------------
  const CFG = {
    listUrl: (secUid, cursor) =>
      `/api/repost/item_list/?aid=1988&count=30&cursor=${cursor}&secUid=${encodeURIComponent(secUid)}`,
    // Verifiziert 2026-11-27: so ruft tiktok.com selbst "Repost entfernen" auf (F.h.post mit query {item_id})
    deleteUrl: (itemId) => `/tiktok/v1/upvote/delete?aid=1988&item_id=${itemId}`,
    delayMin: 900,      // ms zwischen zwei Loeschungen (zufaellig zwischen min und max)
    delayMax: 1800,
    backoffMs: 30000,   // erste Pause bei Rate-Limit, verdoppelt sich ...
    maxBackoffMs: 300000, // ... bis max. 5 min
    maxRetries: 6,
    turbo: true,        // parallel loeschen (wie die schnellen Bezahl-Tools)
    concurrency: 8,     // Start-Tempo: gleichzeitige Loeschungen (eine TikTok-Seite = ~8)
    minConcurrency: 2,  // so weit drosselt sich die App bei Rate-Limits herunter
    maxCooldownMs: 3000,// max. zusaetzliche Pause pro Loeschung bei Drosselung
    turboPagePauseMs: 150,
    maxRefetchPerCursor: 60, // so oft denselben Listen-Cursor erneut, solange frische Eintraege nachruecken
    maxSweeps: 100,     // Sicherheitsgrenze fuer komplette Durchlaeufe
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jitter = () => CFG.delayMin + Math.random() * (CFG.delayMax - CFG.delayMin);
  let stopFlag = false;
  let running = false;

  // ---- Wer bin ich? ---------------------------------------------------------
  function readMe() {
    try {
      const el = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
      const d = JSON.parse(el.textContent);
      const u = d.__DEFAULT_SCOPE__['webapp.app-context'].user;
      if (u && u.secUid) return { secUid: u.secUid, uniqueId: u.uniqueId, nickname: u.nickName || u.nickname };
    } catch (_) { /* Seite noch nicht geladen oder nicht angemeldet */ }
    return null;
  }

  async function getJson(url, opts = {}) {
    const res = await fetch(url, { credentials: 'include', ...opts });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* leere Antwort = oft Signatur/Rate-Limit */ }
    return { status: res.status, json, text };
  }

  // ---- Reposts auflisten ----------------------------------------------------
  async function listAll(me, onPage) {
    const ids = [];
    let cursor = 0;
    for (let page = 0; page < 20000; page++) {   // TikTok liefert nur ~8 pro Seite
      if (stopFlag) break;
      let r = await getJson(CFG.listUrl(me.secUid, cursor));
      // Nach einigen hundert Seiten antwortet TikTok leer (Rate-Limit) -> warten und erneut versuchen
      for (let retry = 0; !r.json && retry < CFG.maxRetries && !stopFlag; retry++) {
        log(`Liste: leere Antwort (HTTP ${r.status}) - Rate-Limit, warte ${CFG.backoffMs / 1000}s ...`);
        onPage?.(ids.length, true);
        await sleep(CFG.backoffMs);
        r = await getJson(CFG.listUrl(me.secUid, cursor));
      }
      if (!r.json) { if (stopFlag) break; throw new Error(`Liste: TikTok antwortet nicht mehr (HTTP ${r.status}). Spaeter erneut versuchen.`); }
      const items = r.json.itemList || [];
      for (const it of items) ids.push({ id: it.id, desc: (it.desc || '').slice(0, 60), author: it.author?.uniqueId });
      onPage?.(ids.length);
      if (!r.json.hasMore) break;
      cursor = r.json.cursor;
      await sleep(400);
    }
    return ids;
  }

  // ---- Einen Repost entfernen -----------------------------------------------
  // Liefert {ok, rate}: rate=true, wenn es (auch) an einer Drosselung lag -> fuer adaptives Tempo.
  async function unrepost(id) {
    let sawRate = false;
    for (let attempt = 0; attempt <= CFG.maxRetries; attempt++) {
      const r = await getJson(CFG.deleteUrl(id), { method: 'POST' });
      const code = r.json?.status_code;
      // Antwort bei Erfolg: {"delete_result":{"delete_video_status":1,...},"status_code":0?}
      if (r.json?.delete_result?.delete_video_status === 1 || (code === 0 && r.status === 200)) return { ok: true, rate: sawRate };
      const rateLimited = r.status === 429 || !r.json || code === 10000 || code === 2484;
      if (rateLimited) sawRate = true;
      log(`  ${id}: Fehler (HTTP ${r.status}, status_code=${code ?? '-'} ${r.json?.status_msg ?? ''})`);
      if (!rateLimited || attempt === CFG.maxRetries) return { ok: false, rate: rateLimited };
      const w = CFG.backoffMs * 2 ** attempt;
      log(`  Drosselung bei Loeschung, warte ${Math.round(w / 1000)}s ...`);
      await sleep(w);
      if (stopFlag) return { ok: false, rate: true };
    }
    return { ok: false, rate: sawRate };
  }

  // ---- Ablauf ---------------------------------------------------------------
  // Schneller Status-Check: nur EINE Listen-Abfrage. Vollstaendiges Vorab-Zaehlen gibt es
  // bewusst nicht mehr - das Auflisten ist die von TikTok gedrosselte Ressource, und tausende
  // Abrufen nur fuer eine Zahl loesen genau die Sperre aus, ohne etwas zu entfernen.
  async function check() {
    const me = readMe();
    if (!me) return setStatus('Bitte zuerst bei TikTok anmelden (danach Seite neu laden).');
    setStatus('Pruefe ...');
    const r = await getJson(CFG.listUrl(me.secUid, 0));
    if (!r.json) return setStatus('TikTok drosselt gerade (leere Antwort). Spaeter erneut - oder einfach "Entfernen" starten, laeuft automatisch an.');
    const n = (r.json.itemList || []).length;
    if (!n && !r.json.hasMore) return setStatus(`@${me.uniqueId}: keine Reposts (mehr) da.`);
    setStatus(`@${me.uniqueId}: Liste laedt (${n} auf erster Seite${r.json.hasMore ? ', mehr vorhanden' : ''}). "Entfernen" kann laufen.`);
  }

  async function removeAll() {
    if (running) return;
    const me = readMe();
    if (!me) return setStatus('Bitte zuerst bei TikTok anmelden (danach Seite neu laden).');
    if (!confirm(`ALLE Reposts von @${me.uniqueId} entfernen?\n\nDas laesst sich nicht automatisch rueckgaengig machen.\nDu kannst jederzeit mit "Stopp" abbrechen.`)) {
      return setStatus('Abgebrochen.');
    }
    running = true; stopFlag = false; setBusy(true);
    let done = 0, failed = 0;
    const doneIds = new Set();      // erfolgreich entfernt -> nie erneut anfassen
    const failedIds = new Set();    // dauerhaft fehlgeschlagen -> ueberspringen
    const t0 = Date.now();
    // Adaptives Tempo: startet bei den CFG-Werten und passt sich TikToks Drosselung an.
    let conc = CFG.turbo ? CFG.concurrency : 1;
    let cooldown = 0;               // zusaetzliche Pause pro Loeschung (ms), waechst bei Drosselung
    const fmt = () => {
      const secs = (Date.now() - t0) / 1000;
      return `Entfernt: ${done}   Fehler: ${failed}   ${(done / Math.max(secs, 0.1)).toFixed(1)}/s   Tempo: ${conc}x`;
    };
    // Liste holen; bei Drosselung (leere Antwort) mit wachsender Pause warten und weiterprobieren.
    const getList = async (cursor) => {
      let wait = CFG.backoffMs;
      while (!stopFlag) {
        const r = await getJson(CFG.listUrl(me.secUid, cursor));
        if (r.json) return r.json;
        const until = new Date(Date.now() + wait).toLocaleTimeString();
        log(`TikTok drosselt die Liste. Naechster Versuch um ${until}.`);
        setStatus(`${fmt()}   Warte auf TikTok bis ${until} ...`);
        await sleep(wait);
        wait = Math.min(wait * 2, CFG.maxBackoffMs);
      }
      return null;
    };

    // Eine Seite loeschen: conc Worker gleichzeitig (adaptiv), jeweils mit optionalem Cooldown.
    const deletePage = async (page) => {
      let next = 0, pageRate = 0;
      const worker = async () => {
        while (next < page.length && !stopFlag) {
          const it = page[next++];
          const { ok, rate } = await unrepost(it.id);
          if (ok) { done++; doneIds.add(it.id); } else { failed++; failedIds.add(it.id); }
          if (rate) pageRate++;
          log(`${ok ? '✓' : '✗'} ${it.author?.uniqueId ? '@' + it.author.uniqueId + ': ' : ''}${(it.desc || it.id).slice(0, 60)}`);
          setStatus(fmt());
          const pause = CFG.turbo ? cooldown : jitter();
          if (pause) await sleep(pause);
        }
      };
      await Promise.all(Array.from({ length: conc }, worker));
      // Adaptiv nachregeln: bei Drosselung langsamer, bei sauberer Seite wieder schneller.
      if (pageRate > 0) {
        conc = Math.max(CFG.minConcurrency, Math.floor(conc / 2));
        cooldown = Math.min(CFG.maxCooldownMs, cooldown * 2 + 400);
        log(`Drosselung erkannt -> langsamer (Tempo ${conc}x, Pause ${cooldown}ms).`);
      } else if (CFG.turbo) {
        cooldown = Math.max(0, cooldown - 150);
        if (cooldown === 0) conc = Math.min(CFG.concurrency, conc + 1);
      }
    };

    try {
      // Vollstaendige Durchlaeufe: durch die GANZE Liste blaettern und loeschen. TikToks Liste
      // hinkt nach dem Loeschen nach (zeigt an Position 0 noch geloeschte Eintraege), deshalb
      // reicht Position 0 allein nicht - wir blaettern vorwaerts an den Geistern vorbei.
      // Pro Cursor wird wiederholt, solange dort frische Eintraege nachruecken; danach weiter.
      // Ein kompletter Durchlauf ohne einen einzigen frischen Eintrag = fertig.
      let sweeps = 0;
      while (!stopFlag) {
        let cursor = 0, freshThisSweep = 0;
        while (!stopFlag) {
          let refetch = 0, hadFresh = false, json;
          do {
            json = await getList(cursor);
            if (!json) break;                       // gestoppt
            const page = (json.itemList || []).filter((it) => !doneIds.has(it.id) && !failedIds.has(it.id));
            hadFresh = page.length > 0;
            if (hadFresh) { freshThisSweep += page.length; await deletePage(page); }
            setProgress(done, done + 8);            // grober Live-Balken (keine Vorab-Zahl)
          } while (hadFresh && ++refetch < CFG.maxRefetchPerCursor && !stopFlag);
          if (!json || !json.hasMore) break;        // Ende der Liste -> Durchlauf fertig
          cursor = json.cursor;
          if (CFG.turbo) await sleep(CFG.turboPagePauseMs);
        }
        if (freshThisSweep === 0) break;            // nichts Frisches mehr gefunden -> fertig
        if (++sweeps > CFG.maxSweeps) { log('Maximale Durchlaeufe erreicht.'); break; }
        log(`Durchlauf ${sweeps}: ${done} entfernt, naechster Durchlauf ...`);
        if (failed >= 40 && done === 0) { log('Zu viele Fehler am Stueck, breche ab.'); break; }
      }
      setStatus(`${stopFlag ? 'Gestoppt' : 'Fertig'}. ${fmt()}`);
    } catch (e) {
      setStatus('Fehler: ' + e.message); log(String(e.stack || e));
    } finally {
      running = false; setBusy(false);
    }
  }

  // ---- UI -------------------------------------------------------------------
  let $status, $log, $bar, $btnCount, $btnRun, $btnStop;
  function setStatus(s) { if ($status) $status.textContent = s; }
  function log(s) { if (!$log) return; const d = document.createElement('div'); d.textContent = s; $log.prepend(d); }
  function setProgress(a, b) { if ($bar) $bar.style.width = `${b ? Math.min(100, (a / b) * 100) : 0}%`; }
  function setBusy(b) { if (!$btnRun) return; $btnCount.disabled = b; $btnRun.disabled = b; $btnStop.disabled = !b; }

  function mount() {
    if (document.getElementById('unrepost-panel') || !document.body) return;
    const p = document.createElement('div');
    p.id = 'unrepost-panel';
    p.innerHTML = `
      <style>
        #unrepost-panel{position:fixed;right:16px;bottom:16px;z-index:2147483647;width:340px;font:13px/1.4 system-ui,sans-serif;
          background:#18181c;color:#eee;border:1px solid #333;border-radius:12px;box-shadow:0 8px 30px #0008;padding:12px}
        #unrepost-panel h3{margin:0 0 8px;font-size:14px;display:flex;justify-content:space-between;align-items:center}
        #unrepost-panel button{background:#fe2c55;color:#fff;border:0;border-radius:8px;padding:7px 10px;cursor:pointer;font-weight:600}
        #unrepost-panel button.sec{background:#333}
        #unrepost-panel button:disabled{opacity:.4;cursor:default}
        #unrepost-panel .row{display:flex;gap:6px;margin:8px 0}
        #unrepost-panel .bar{height:4px;background:#333;border-radius:2px;overflow:hidden}
        #unrepost-panel .bar i{display:block;height:100%;width:0;background:#fe2c55;transition:width .3s}
        #unrepost-panel .log{max-height:160px;overflow:auto;margin-top:8px;font:11px/1.4 ui-monospace,monospace;color:#aaa}
        #unrepost-panel .min{background:none;color:#888;padding:0 4px}
      </style>
      <h3>unrepost <button class="min" title="Ein-/Ausklappen">–</button></h3>
      <div class="body">
        <div class="st">Bereit.</div>
        <div class="row">
          <button class="sec" data-a="count">Status</button>
          <button data-a="run">Alle Reposts entfernen</button>
          <button class="sec" data-a="stop" disabled>Stopp</button>
        </div>
        <label style="display:flex;gap:6px;align-items:center;margin:0 0 8px;color:#bbb">
          <input type="checkbox" data-a="turbo" checked> Turbo (parallel, schnell)
        </label>
        <div class="bar"><i></i></div>
        <div class="log"></div>
      </div>`;
    document.body.appendChild(p);
    $status = p.querySelector('.st'); $log = p.querySelector('.log'); $bar = p.querySelector('.bar i');
    $btnCount = p.querySelector('[data-a=count]'); $btnRun = p.querySelector('[data-a=run]'); $btnStop = p.querySelector('[data-a=stop]');
    $btnCount.onclick = () => check().catch((e) => setStatus('Fehler: ' + e.message));
    $btnRun.onclick = () => removeAll();
    const $turbo = p.querySelector('[data-a=turbo]');
    $turbo.checked = CFG.turbo;
    $turbo.onchange = () => { CFG.turbo = $turbo.checked; };
    $btnStop.onclick = () => { stopFlag = true; setStatus('Stoppe nach aktuellem Eintrag ...'); };
    p.querySelector('.min').onclick = () => { const b = p.querySelector('.body'); b.style.display = b.style.display === 'none' ? '' : 'none'; };
    const me = readMe();
    setStatus(me ? `Angemeldet als @${me.uniqueId}. Bereit.` : 'Bitte bei TikTok anmelden.');
  }

  // TikTok ist eine SPA und baut den Body neu auf -> Panel bei Bedarf wieder einhaengen.
  const ensure = () => { try { mount(); } catch (_) {} };
  document.addEventListener('DOMContentLoaded', ensure);
  setInterval(ensure, 1500);

  // Fuer Tests aus der Konsole
  window.unrepost = { check, removeAll, listAll: () => listAll(readMe()), cfg: CFG };
})();
