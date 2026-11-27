// unrepost – entfernt alle eigenen TikTok-Reposts auf einmal.
//
// Aufbau: ein Fenster mit tiktok.com. Du meldest dich dort selbst an (die App sieht
// keine Zugangsdaten). Ein eingeblendetes Panel (inject/unrepost.js) laeuft im Kontext
// der TikTok-Seite und nimmt die Reposts ueber TikToks eigene Web-Schnittstellen zurueck.
// Die Anmeldung bleibt im WebView2-Profil der App gespeichert.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{WebviewUrl, WebviewWindowBuilder};

const INJECT: &str = include_str!("../inject/unrepost.js");

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let url = "https://www.tiktok.com/".parse().expect("url");
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("unrepost – TikTok-Reposts entfernen")
                .inner_size(1200.0, 860.0)
                .initialization_script(INJECT)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fehler beim Start von unrepost");
}
