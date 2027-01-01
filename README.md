# Chemboard

Soundboard und Voice Changer für Windows. Keine Admin-Rechte, keine Paywall, kein Konto.

**[Neueste Version herunterladen](https://github.com/Chemistry7197/Chemboard/releases/latest)**

![Das Soundboard mit farbigen Knöpfen nach Gruppen](docs/board.png)

## Was es kann
- **Soundboard:** 168 Sounds, eigene Boards, Tasten, die auch im Spiel gehen, Zuschneiden, Tempo, Aufnehmen
- **Voice Changer:** 29 Stimmen, eigene Mischungen und eine Stimmprobe zum Ausprobieren
- **Musik:** Ton aus Spotify oder einem anderen Programm mit ins Mikrofon geben, automatisch laut genug
- **MyInstants:** direkt in der App suchen, abspielen und aufs Board legen
- **Discord-Präsenz:** zeigt grob, was du machst, nie welchen Sound oder welche Stimme. Abschaltbar
- **Tasten:** Jede Taste geht, auch einzelne Buchstaben und die Seitentasten der Maus. Chemboard vergleicht sie nur mit deinen Belegungen und speichert oder verschickt nichts
- **Community:** Sounds teilen und laden, neue Uploads werden vorher geprüft

![Die Stimmen mit den Reglern der Mischung](docs/voice.png)

## Starten
- `Chemboard-Setup.exe` installiert Chemboard für dein Benutzerkonto, ohne Admin-Rechte. Den Ordner wählst du selbst. Startet schneller.
- `Chemboard.exe` läuft ohne Installation.

Beide nutzen dieselben Daten in `%APPDATA%\Chemboard`. Die Dateien sind nicht signiert, deshalb kann Windows beim ersten Start warnen.

**Damit andere dich hören,** braucht Windows ein virtuelles Mikrofon, zum Beispiel SteelSeries Sonar oder [VB-CABLE](https://vb-audio.com/Cable/). VB-CABLE braucht einmal Admin-Rechte. Hast du welche, wähle im Setup „Ja, ich habe Admin-Rechte“, oder klick später in den Einstellungen auf „Virtuelles Mikrofon einrichten (Admin)“: Chemboard lädt VB-CABLE dann direkt von VB-Audio und startet dessen Installation. VB-CABLE ist Donationware von [www.vb-cable.com](https://www.vb-cable.com), jede Unterstützung ist dort willkommen. Chemboard zeigt dir, was du in Discord auswählen musst. Ohne Admin-Rechte kannst du in Discord das Chemboard-Fenster mit Ton teilen, dann hören die anderen Sounds und Musik.

## Aus dem Quellcode
```
npm install
npm start        # App starten
npm test         # Ton, Server und Programmliste prüfen
npm run dist     # beide EXE-Dateien nach dist/ bauen
```

## Aufbau
| Datei | Aufgabe |
|---|---|
| `main.js`, `preload.js` | Fenster, globale Tasten, Dateien, Sicherung, Netzwerk |
| `apps.js` | Findet laufende Programme für den Tab Musik |
| `presence.js` | Verbindung zur Discord-App für die Präsenz |
| `renderer/app.js` | Start und Zusammenspiel |
| `renderer/state.js`, `ui.js` | Gespeicherter Zustand, Bausteine der Oberfläche |
| `renderer/board.js`, `voice.js`, `music.js`, `web.js`, `community.js`, `settings.js`, `mixer.js` | Je ein Bereich |
| `renderer/devices.js`, `keys.js` | Audiogeräte und Einrichtung, Tasten |
| `renderer/audio.js` | Audiowege, Lautstärke-Angleichung, Stimmkette |
| `renderer/voice-processor.js`, `limiter.js`, `leveler.js` | Echtzeit-Stimme, Limiter und Musik-Lautstärke |
| `cloud/` | Community bei Supabase: `schema.sql` und Edge Function `community.ts` |
| `server/server.js` | Community-Server für den eigenen PC oder eigenen Host |

## Community
Die App nutzt die Chemboard-Community bei Supabase. Neue Uploads sind erst nach Freigabe sichtbar.
Moderator wird man mit einem Einmal-Code (Einstellungen > Community). Einen neuen Code anlegen, im SQL-Editor von Supabase:
```sql
insert into community.claims values (encode(sha256('MEINCODE123'::bytea), 'hex'), now() + interval '1 day');
```
Code nur aus Großbuchstaben und Ziffern, möglichst lang. Er gilt einmal.

Eigener Server mit Node 18+:
```
ADMIN_TOKEN=langes-geheimnis PORT=8080 DATA_DIR=/pfad/daten node server/server.js
```
`TRUST_PROXY=1` nur hinter einem eigenen Reverse-Proxy setzen, für den Betrieb im Internet HTTPS davorschalten.

MyInstants ist ein fremder Dienst; Chemboard gehört nicht dazu. Die mitgelieferten Sounds sind synthetisch erzeugt (`tools/make_sounds.py`).

Die Schrift Baloo 2 steht unter der SIL Open Font License (`assets/fonts/OFL.txt`).

Verwendete Software und Lizenzen stehen in [`assets/licenses.txt`](assets/licenses.txt).
