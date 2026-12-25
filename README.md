# Drachenflug

Fantasy-Spiel in Unity: auf Drachen fliegen, zu Fuss sammeln, bauen und kämpfen. Diese App lädt das Spiel, hält es aktuell und startet es.

## Installieren

1. Unter **Releases** die neueste `Drachenflug-Setup-x.y.z.exe` herunterladen.
2. Starten. Windows zeigt beim ersten Mal „Der Computer wurde durch Windows geschützt", weil die App nicht signiert ist: **Weitere Informationen → Trotzdem ausführen**.
3. In der App auf **Laden und spielen** klicken. Das Spiel ist mehrere GB gross.

Die Steuerung steht im Spiel: Esc, dann Tasten oder Hilfe.

## Updates

- Die App prüft beim Start und danach alle 30 Minuten, ob es eine neue App-Version gibt, und lädt sie im Hintergrund.
- Neue Spielversionen lädt sie vor dem Spielen. Spielstände und Einstellungen bleiben erhalten.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `app/main.js` | Fenster, App-Updates |
| `app/unity.js` | Spiel suchen, laden, entpacken, starten. Endcode 211 oder 212 des Spiels heisst: neu starten mit DirectX 11 oder 12 |
| `app/start/` | Startseite |
| `scripts/update-veroeffentlichen.sh` | Neue App-Version veröffentlichen |

Lokal testen: `npm install`, dann `npm start`. Installer ohne Hochladen: `npm run dist` (auf Windows).

## Lizenz

Nur Spielen erlaubt, alles andere vorbehalten: siehe [LICENSE.md](LICENSE.md). Fremd-Bausteine: [DRITTANBIETER.md](DRITTANBIETER.md).
