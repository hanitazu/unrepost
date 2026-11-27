# unrepost

Entfernt **alle eigenen TikTok-Reposts auf einmal**. Kostenlos, lokal, Rust/Tauri.

## Benutzen
1. `target\release\bundle\nsis\unrepost_0.1.0_x64-setup.exe` installieren (oder direkt `target\release\unrepost.exe` starten).
2. Im Fenster ganz normal bei TikTok anmelden. Die Anmeldung bleibt gespeichert.
3. Unten rechts im Panel:
   - **Status**: eine einzige schnelle Abfrage. Sagt, ob die Liste gerade laedt oder TikTok drosselt.
   - **Alle Reposts entfernen**: fragt einmal nach und raeumt dann auf.
   - **Turbo**: an = parallel (schnell, Standard); aus = einer nach dem anderen (schonend).
   - **Stopp**: haelt an. Erneut starten macht dort weiter (bereits Entferntes wird nicht erneut angefasst).

## Tempo und TikToks Drosselung (wichtig)
Der Engpass ist **nicht** das Loeschen, sondern das **Auflisten**: TikTok gibt die eigene
Repost-/Video-Liste nur in Haeppchen von ~8 Eintraegen pro Abfrage heraus und drosselt diesen
Endpunkt nach zu vielen Abrufen (dann kommen leere Antworten; der For-You-Feed laeuft dabei weiter).
Das betrifft **jedes** Tool gleichermassen, auch die Bezahl-Apps - es gibt keinen legitimen Weg daran vorbei.
Deshalb:
- **Kein Vorab-Zaehlen** (das verbrennt nur Listen-Budget und loest die Sperre aus).
- Entfernt wird **direkt**, und die Liste wird nur so oft abgefragt wie noetig.
- **Adaptives Tempo**: bei Drosselung wird automatisch langsamer (bis 2x) und danach wieder schneller (bis 8x).
- Bei leerer (gedrosselter) Antwort wartet die App mit wachsender Pause (30 s -> 5 min) und macht dann allein weiter.
- Wird dabei ausgeloest, sollte man TikTok waehrenddessen sonst nirgends benutzen.

## Wie es funktioniert
- Tauri-Fenster laedt `https://www.tiktok.com/` und spielt `inject/unrepost.js` als Initialisierungsskript ein.
- Das Skript laeuft im Kontext der TikTok-Seite, also mit deiner Sitzung; TikToks eigenes Sicherheits-SDK signiert die Anfragen wie bei normalen Klicks. Die App sieht keine Zugangsdaten.
- Endpunkte (am 2026-11-27 an einem echten Konto verifiziert, aus TikToks eigenem Web-Code):
  - Liste: `GET /api/repost/item_list/?aid=1988&count=30&cursor=N&secUid=...` (liefert ca. 8 pro Seite)
  - Entfernen: `POST /tiktok/v1/upvote/delete?aid=1988&item_id=ID` (identisch mit dem "Repost entfernen"-Klick auf tiktok.com; Erfolg = `delete_result.delete_video_status == 1`)
- Loesch-Schleife: holt immer wieder Seite 0 und arbeitet sie ab, bis nichts mehr kommt. Dauerhaft fehlschlagende Eintraege werden uebersprungen.

## Entwicklung
```powershell
node tests\loop.test.js     # Offline-Tests der Schleife gegen simuliertes TikTok
cargo build                 # Debug
cargo tauri build           # Release + Installer
```

Hintergrund: Funktion nachgebaut nach Analyse von Redact (siehe `re-lab\work\app`). Redacts Plattform-Module werden zur Laufzeit von deren Server geladen und wurden bewusst **nicht** verwendet; diese App nutzt ausschliesslich TikToks oeffentliche Web-Schnittstellen.
