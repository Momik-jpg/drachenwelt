# Drachenflug – Windows-App

Die NEXUS-Testwelt als richtige Windows-App: als Glutdrache über ein Alpental fliegen, Feuer speien,
Wälder abbrennen, Stein zu Magma schmelzen. Läuft komplett offline und aktualisiert sich selbst.

## Installieren

1. Unter **Releases** die neueste `Drachenflug-Setup-x.y.z.exe` herunterladen.
2. Starten. Windows zeigt beim ersten Mal „Der Computer wurde durch Windows geschützt“, weil die App
   nicht signiert ist: **Weitere Informationen → Trotzdem ausführen**.
3. Installationsordner wählen, fertig. Danach gibt es „Drachenflug“ auf dem Desktop und im Startmenü.

**F11** schaltet Vollbild um, **P** zeigt die Leistung (fps, GPU-Zeit, Auflösung, Grafikkarte),
**U** schaltet die automatische Auflösung um (automatisch / immer 100 %).
Steuerung steht im Startbildschirm.

Die App passt die Auflösung selbst an, damit das Spiel möglichst mit 60 fps läuft (zwischen 50 und 100 %).
Die Grafikkarte steht auf dem Startbildschirm; steht dort SwiftShader oder „Basic Render“, nutzt Windows
keine echte Grafikkarte (Grafiktreiber aktualisieren).

Fremd-Bausteine und ihre Lizenzen: [DRITTANBIETER.md](DRITTANBIETER.md).

## Unity-Version (volle Leistung)

Auf dem Startbild lädt der Knopf „Unity-Version (volle Leistung)“ die native Unity-Fassung (beim ersten Mal und bei Updates mehrere GB, ab 0.5.0 in zwei Teilen)
und startet sie. Sie läuft direkt auf der Grafikkarte statt im Browser-Kern. Inhalt: Meilenstein 1 aus dem
Drachen-Masterplan (Basaltklippe, See, Steinplatte, Horst). Steuerung: WASD, Maus, Leertaste springen/steigen,
Strg sinken, Shift beschleunigen, linke Maus Biss, rechte Maus Feuerstoss, F Landeanflug, E Feueratem halten,
Esc Menü (dort auch Tasten belegen). Neue Unity-Fassungen lädt die App selbst nach.

## Updates

- Die App prüft beim Start und danach alle 30 Minuten, ob es eine neue Version gibt.
- Ein Update lädt sie im Hintergrund. Unten links steht dann „Update x.y.z bereit · Jetzt neu starten“.
  Wer nicht klickt, bekommt das Update beim nächsten Beenden automatisch installiert.
- Spielstände/Einstellungen bleiben erhalten.

## Neue Version veröffentlichen

```bash
scripts/update-veroeffentlichen.sh          # 0.1.0 -> 0.1.1
scripts/update-veroeffentlichen.sh minor    # 0.1.x -> 0.2.0
```

Das Skript holt die aktuelle Browser-Version aus `/mnt/project-files/drachenwelt/site`
(oder einem anderen Ordner als 2. Argument) nach `spiel-quelle/`, erhöht die Version und pusht nach `main`.
Sobald sich die Version in `package.json` ändert, baut GitHub Actions (`.github/workflows/release.yml`) auf Windows den Installer und
legt ihn mit `latest.yml` als Release `vX.Y.Z` ab. Daraus holen sich die installierten Apps das Update.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `spiel-quelle/` | Das Spiel, wie es im Browser läuft (three.js, Assets). Wird nur kopiert, nie von Hand geändert. |
| `scripts/spiel-bauen.mjs` | Bündelt three.js und alle Module zu `spiel/spiel.js`, Schriften lokal, Update-Anzeige rein. |
| `app/` | Electron: Fenster, `app://`-Protokoll für die lokalen Dateien, Auto-Updater, Update-Anzeige. |
| `build/` | App-Symbol. |

Lokal testen: `npm install`, dann `npm start`. Installer ohne Hochladen: `npm run dist` (auf Windows).

## Lizenz

Nur Spielen erlaubt, alles andere vorbehalten: siehe [LICENSE.md](LICENSE.md).
