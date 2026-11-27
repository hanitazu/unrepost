# unrepost

Entfernt **alle eigenen TikTok-Reposts auf einmal**. Kostenlos, lokal, Rust/Tauri.

## Benutzen
1. `target\release\bundle\nsis\unrepost_0.1.0_x64-setup.exe` installieren (oder direkt `target\release\unrepost.exe` starten).
2. Im Fenster ganz normal bei TikTok anmelden. Die Anmeldung bleibt gespeichert.
3. Unten rechts im Panel:
   - **Zaehlen**: zaehlt alle Reposts (nur lesen, dauert bei tausenden ein paar Minuten).
   - **Alle Reposts entfernen**: fragt einmal nach und entfernt dann einen nach dem anderen.
   - **Stopp**: haelt nach dem aktuellen Eintrag an. Erneut starten macht dort weiter.

Tempo: ca. 0,9-1,8 s pro Repost (ca. 2.000 pro Stunde). Bei Rate-Limit pausiert die App 60 s automatisch.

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
