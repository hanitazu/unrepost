# 🧹 unrepost

**Entfernt alle deine TikTok-Reposts auf einmal – geschrieben in Rust.**
Kein Abo, kein Konto bei Dritten, keine Zugangsdaten aus der Hand gegeben.

![unrepost](docs/screenshot.png)

## Warum unrepost?

TikTok hat keinen Knopf, um alle Reposts auf einmal zu entfernen – man müsste jedes Video einzeln von Hand zurücknehmen. Tools, die das können, kosten Abo und laden dafür deine Login-Cookies aus allen Browsern aus. unrepost macht nur das eine, kostenlos, und du meldest dich einfach selbst an.

- **~5 MB** großer Installer, keine Abhängigkeiten außer dem vorinstallierten WebView2
- **Du meldest dich selbst bei TikTok an** – die App sieht deine Zugangsdaten nie
- Nutzt **nur TikToks eigene Website**, genau die Aufrufe wie der „Repost entfernen“-Knopf
- **Turbo**: entfernt mehrere Reposts gleichzeitig

## Funktionen

- **Alle Reposts auf einmal** – ein Klick, eine Nachfrage, dann räumt die App auf
- **Turbo** (an/aus) – parallel und schnell, oder schonend einer nach dem anderen
- **Selbstregelndes Tempo** – bremst TikTok, wird die App automatisch langsamer und danach wieder schneller
- **Vollständig** – blättert durch die ganze Liste und wiederholt komplette Durchläufe, bis wirklich nichts mehr übrig ist, auch wenn TikToks Liste nach dem Löschen nachhinkt
- **Robust gegen Drosselung** – bei leeren Antworten wartet die App mit wachsender Pause und macht allein weiter
- **Kein Doppel-Löschen** – entfernte Reposts werden nie erneut angefasst
- **Stopp jederzeit** – erneut starten macht dort weiter
- **Live-Protokoll** mit Zähler und Tempo

## Benutzung

1. `unrepost_x64-setup.exe` aus den [Releases](https://github.com/hanitazu/unrepost/releases/latest) laden und installieren (oder die portable `unrepost.exe`).
2. Im Fenster ganz normal bei TikTok anmelden. Die Anmeldung bleibt gespeichert.
3. Unten rechts im Panel auf **Alle Reposts entfernen** klicken und die Nachfrage bestätigen.
4. Fenster offen lassen, bis oben **Fertig** steht. Fertig.

Der Button **Status** macht eine einzige schnelle Abfrage und sagt, ob die Liste gerade lädt oder TikTok drosselt.

## Tempo & TikToks Drosselung

Der Engpass ist nicht das Löschen, sondern das **Auflisten**: TikTok gibt die eigene Repost-Liste nur in Häppchen von etwa acht Einträgen pro Abfrage heraus und drosselt diesen Endpunkt nach sehr vielen Abrufen – dann kommen vorübergehend leere Antworten. Das betrifft **jedes** Tool gleichermaßen. Bei einigen tausend Reposts dauert das Aufräumen deshalb eher Minuten bis Stunden, nicht Sekunden. unrepost holt das Beste raus, das ohne Tricks am Schutz von TikTok möglich ist: Wird gedrosselt, wartet es und macht automatisch weiter. Benutze TikTok während eines großen Laufs am besten sonst nirgends.

## Selbst bauen

Voraussetzungen: Windows 10/11 (WebView2 ist vorinstalliert), [Rust](https://rustup.rs), die Visual Studio Build Tools (C++) und die [Tauri-CLI](https://tauri.app) (`cargo install tauri-cli`).

```powershell
git clone https://github.com/hanitazu/unrepost.git
cd unrepost
cargo tauri build
```

Die Logik, die in tiktok.com eingeblendet wird, steht in [`inject/unrepost.js`](inject/unrepost.js) und lässt sich offline testen:

```powershell
node tests\loop.test.js
```

## Technik

- **Rust** mit [Tauri 2](https://tauri.app); das Fenster lädt `https://www.tiktok.com/`
- Die Aufräum-Logik läuft als eingeblendetes Panel **im Kontext der TikTok-Seite** – Anfragen gehen mit deiner Sitzung raus und werden von TikToks eigenem Signatur-SDK mitsigniert, wie bei normalen Klicks
- Verwendete, öffentlich sichtbare Web-Aufrufe: `GET /api/repost/item_list/` (listen) und `POST /tiktok/v1/upvote/delete` (entfernen) – identisch mit dem, was tiktok.com selbst beim „Repost entfernen“ aufruft
- Die Anmeldung bleibt im WebView2-Profil der App, lokal auf deinem PC

## Fragen

**Sieht die App mein Passwort?**
Nein. Du meldest dich direkt auf der echten TikTok-Seite im App-Fenster an. Die App liest keine Eingaben und speichert keine Zugangsdaten.

**Kann ich dafür gesperrt werden?**
unrepost macht nichts anderes, als deine eigenen Reposts zu entfernen – dieselbe Aktion wie der Knopf auf der Website, nur für alle auf einmal. Es werden keine Schutzmechanismen umgangen. Eine Garantie gibt es trotzdem nicht; bei sehr vielen Reposts drosselt TikTok vorübergehend. Nutzung auf eigene Verantwortung.

**Warum geht es nicht „in Sekunden“?**
Weil TikTok die Liste nur in kleinen Häppchen herausgibt und das Abfragen drosselt. Das ist die Grenze, an die jedes Tool stößt.

**Lässt sich das rückgängig machen?**
Nein, entfernte Reposts kommen nicht automatisch zurück. Die App fragt deshalb einmal nach, bevor sie loslegt.

## Über das Projekt

unrepost ist mein eigenes Projekt – Idee, Design und Richtung kommen von mir. Bei der Umsetzung hat mir KI geholfen.

Nicht verbunden mit TikTok oder ByteDance.

## Lizenz

[MIT](LICENSE)
