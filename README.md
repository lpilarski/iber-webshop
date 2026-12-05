# iBer Eyewear App – B2B-Prototyp

Klickbarer Entwurf einer B2B-Bestell-App für Optiker im Pinterest-Stil.
Reines HTML/CSS/JS, ohne Build-Schritt und ohne Server: `app/index.html` im Browser öffnen
(am besten in der Handy-Ansicht der Entwicklertools).

## Bildschirme

- Startbildschirm – schwarz, originales iBer-Logo 2025
- Entdecken – Kachel-Feed, Kollektionen Moloka, Success, Bergman, Trunique, NCE, Suche, Leiste „Neu bei iBer“
- Produkt – großes Bild, Farben, Maße, Großhandelspreis, Verfügbarkeit, In den Warenkorb
- Warenkorb – Mengen, Bemerkung, Bestellung absenden
- Neuheiten, Meine Favoriten, Nachbestellen (mit einem Tipp aus der Bestellhistorie), Konto (Demo-Anmeldung)

Preise, Warenkorb und Nachbestellen sind erst nach der Anmeldung sichtbar (Demo-Anmeldung, es wird nichts geprüft).
Der Zustand (Warenkorb, Favoriten, Anmeldung, Bestellungen) liegt im `localStorage` des Browsers.

## Platzhalter

- Produktbilder sind SVG-Zeichnungen der Fassungsform (`app/js/frames.js`), bis echte Fotos vorliegen.
- Modelle, Preise, Maße, Bestand und Slogans in `app/js/data.js` sind erfundene Demodaten.
- Ausnahme: Moloka, Success und Bergman sind echte Modelle mit Fotos und Daten des Herstellers (`app/js/moloka.js`,
  `app/js/success.js`, `app/js/bergman.js`), erzeugt aus den heruntergeladenen Ordnern mit einem Werkzeug für alle
  Marken; Auswahl in `tools/<marke>-models.json` (ohne `--models`: Moloka):

      node tools/import-brand.cjs <foto-ordner> <catalog.json> [--models tools/success-models.json] [--check]

  Die Foto-Ordner liegen außerhalb des Repos (Fotos des Herstellers, `index.csv` mit sha256 jedes Fotos); die
  Seitendaten liegen bei jeder Marke als `catalog.json` im selben Ordner, also immer `<foto-ordner>/catalog.json`:

  | Marke   | `<foto-ordner>` (unter `C:/Lukas/iber Gmbh 11.02.2026/oprawy/`)               | `--models`                   |
  |---------|------------------------------------------------------------------------------|------------------------------|
  | Moloka  | `Moloka/Zdjecia ze strony molokaeyewear.pl 2026-11-29`                       | (ohne)                       |
  | Success | `Oko Optical/Zdjecia ze strony moonlight.pl 2026-11-30`                      | `tools/success-models.json`  |
  | Bergman | `Bergman-Prostaf- Kollektion/Zdjecia ze strony bergman.pl 2026-11-30`        | `tools/bergman-models.json`  |

  Was eine Umwandlung ergab (PNG-Fotos → JPEG, Miniaturen), schreibt der Import nach `tools/<marke>-made.json`
  (Eingabe, Skript, sha256 des Ergebnisses; nicht von Hand ändern). Ein Lauf wandelt nur um, was der App fehlt oder
  veraltet ist; `--check` vergleicht die App damit und wandelt nichts um – auf einem anderen Rechner kann Windows aus
  denselben Pixeln andere JPEG-Bytes machen.

  Preis und Bestand sind auch dort Demowerte.
- Die Logo-Dateien in `app/img/` sind 1:1 aus `iber EYEWEAR-LENSES-2025.eps` (in Kurven) umgewandelt.

## Als App installieren (PWA)

Die App ist eine Progressive Web App: Manifest (`app/manifest.webmanifest`), Service Worker (`app/sw.js`, hält die
App offline verfügbar) und Icons aus dem originalen Logo (`app/img/icons/`, erzeugt mit `node tools/make-icons.cjs`).

Ein Service Worker läuft nur über http(s), nicht beim Öffnen als Datei:

    node tools/serve.cjs        # dann http://localhost:8080/ öffnen

Der Server hört nur auf diesem Rechner (127.0.0.1); `node tools/serve.cjs --lan` öffnet ihn fürs lokale Netz.
Die Tailscale-Vorschau (`tailscale serve --bg --https=8443 http://127.0.0.1:8080`) braucht kein `--lan`.

Chrome/Edge bieten dann „App installieren“ an; auf iPhone/iPad in Safari „Teilen → Zum Home-Bildschirm“.
Auf einem Handy im Netzwerk braucht es HTTPS (Hosting), `localhost` gilt nur auf dem eigenen Rechner.

Der Service Worker holt jede Datei zuerst aus dem Netz (eine neue Version ist beim nächsten Start da) und nimmt
den Cache nur offline. Neue Dateien in `app/` in `SHELL` eintragen und dann `CACHE_NAME` hochzählen
(der Test prüft, dass jede Datei aus `app/` dort steht).

## Hosting (app.i-ber.de)

Die App liegt als statische Dateien auf dem Cyberfolks-Hosting von iBer (Subdomain `app.i-ber.de`, HTTPS per
Let's Encrypt, Ordner per „Passwortgeschützte Verzeichnisse“ im DirectAdmin geschützt). Das Manifest wird mit
`crossorigin="use-credentials"` geladen, sonst scheitert die Installation hinter dem Passwort.

Zugangsdaten stehen nur lokal in `agents/deploy.env` (nie im Git):

    FTP_HOST=s64.cyber-folks.pl     # FTP-Server aus dem Panel
    FTP_USER=...                    # FTP-Konto, beschränkt auf den App-Ordner
    FTP_PASS=...
    APP_USER=...                    # Login des Passwortschutzes, nur für die Prüfung nach dem Upload
    APP_PASS=...
    # optional: APP_URL=https://app.i-ber.de/   FTP_DIR=/   (relativ zum FTP-Login-Ordner)

Hochladen (nur von einem sauberen `main`, per FTPS mit `curl`; Dateien werden nur ersetzt, nie gelöscht):

    node tools/deploy.cjs --dry-run     # prüft und zeigt, was hochgeladen würde (nur geänderte Dateien)
    node tools/deploy.cjs --upload      # prüft, lädt nur live fehlende oder abweichende Dateien hoch (index.html
                                        # zuletzt) und vergleicht danach jede Datei live mit app/
    node tools/deploy.cjs --zip app.zip # prüft und schreibt app/ als Zip zum Hochladen im Dateimanager
    node tools/deploy.cjs --zip-changed app-klein.zip
                                        # wie --zip, aber nur Dateien, die live fehlen oder anders sind
    node tools/deploy.cjs --check-only  # nur der Vergleich

`--zip-changed` vergleicht jede Datei der Live-Seite mit `app/` (wie `--check-only`) und packt nur die
abweichenden oder fehlenden – meist ein paar KB statt der ganzen App mit Fotos. Daneben liegt
`<zip>.sha256.txt` (Format von `sha256sum -c`). Weicht nichts ab, wird kein Zip geschrieben (Code 1).
Im Dateimanager wird das kleine Zip genauso entpackt wie das große; danach prüft `--check-only` alle Dateien.
`--zip` (ganze App) bleibt für den Notfall, z. B. wenn der Server neu aufgesetzt wurde.

Genau ein Modus ist Pflicht. Ohne Modus, mit unbekanntem Argument oder `--help` zeigt das Werkzeug nur die
Hilfe und endet mit Code 2, ohne etwas zu lesen oder zu senden (früher startete jeder Tippfehler den Upload).

Vor dem Hochladen (auch bei `--dry-run`, `--zip` und `--zip-changed`) wird nichts gesendet, wenn die Seite ohne Login nicht
mit 401 antwortet (Passwortschutz aus), `HEAD` nicht gepusht ist (≠ `origin/main`) oder Dateien sich von der
Live-Seite unterscheiden, `CACHE_NAME` in `sw.js` aber noch der live Wert ist (Version nicht hochgezählt).
Dateien, die in `app/` gelöscht wurden, bleiben auf dem Server (Hochladen löscht nie). `--orphans` listet sie: jeder
Ordner von `app/` per FTP in EINEM Login, nur lesen, nichts wird gelöscht.

Löschen (DEPLOY-6) in zwei Schritten, nur wenn die Live-Seite gleich `app/` ist (alle Dateien verglichen - sonst könnte die
Live-Version noch einen Namen benutzen, den `app/` nicht mehr hat):
1. `node tools/deploy.cjs --delete-orphans --dry-run --save-plan <plan.txt>` - Probe: verwaiste Ordner werden bis zur letzten
   Datei gelistet (MLSD, ein Login pro Ebene), jede zu löschende Datei wird per Pfad abgefragt (`SIZE`), der Plan
   (`DELE <Datei>` / `RMD <Ordner>`) wird ausgegeben und gespeichert. Nichts wird gelöscht.
2. `node tools/deploy.cjs --delete-orphans --plan <plan.txt> --backup <neuer Ordner>` - löscht auf dem LIVE-Server: frische Liste,
   abgelehnt, wenn sie eine Zeile hat, die nicht im Plan steht; vorher wird jede Datei in den neuen Ordner geladen (`files/`,
   `sha256.txt`, `plan.txt`) und mit der gelisteten Größe verglichen; dann Dateien (tiefste zuerst), dann Ordner, in EINER
   FTP-Sitzung; danach erneut gelistet (0 erwartet) und jede Datei wie nach dem Hochladen geprüft.
Nie gelöscht: `.htaccess*`, `.ftpquota`, `cgi-bin` und jeder Name aus `app/`; liegt eine solche Datei oder ein Link in einem
verwaisten Ordner, wird gar nichts gelöscht.

Ohne Login öffnen sich auf dem Server nur Manifest und Icons (für die Installation: Chrome baut das Icon auf einem
Google-Server ohne Passwort). Die Zeilen dafür stehen am Ende der `.htaccess` auf dem Server, eine Kopie ohne Passwortzeilen
in `tools/htaccess-public.txt`. Neues oder umbenanntes Icon = Namen dort UND auf dem Server ergänzen; `test/pwa.test.cjs`
prüft die Namen, `--check-only` (und die Prüfung nach dem Hochladen) fragt ohne Login: diese Dateien 200, `js/data.js` 401.
Dieselbe Datei enthält die übrigen Serverzeilen ohne Passwort: `http://` leitet mit 301 auf `https://` um, bevor nach dem
Passwort gefragt wird, und jede Antwort ist `Cache-Control: private` (Preise nie in einem fremden Cache): HTML / JS / CSS /
`sw.js` / Manifest `private, no-cache` (immer neu gefragt), Bilder `private, max-age=86400` (ein Tag ohne neue Anfrage - ein
unter demselben Namen ersetztes Foto erscheint bis zu einem Tag später). `--check-only` prüft beides, den Cache-Control
jeder Datei genau gegen die Zeilen dieser Datei.

## Tests

    node --test test/

`test/server.test.cjs` braucht PHP 8.4 (`agents/php/8.4/php.exe`, außerhalb von git, oder `IBER_PHP=<php>`);
ohne PHP schlagen diese Tests fehl, sie werden nicht übersprungen.

## Backend (im Aufbau)

PHP 8.4 ohne Framework (später MariaDB 10.11 über PDO). Aufteilung wie auf dem Server (Cyberfolks):

| Repo | Server | |
|---|---|---|
| `server/` | `~/domains/i-ber.de/iber-backend/` (außerhalb von `public_html`) | Code, `config.php` (Passwörter, nie im Repo; Vorlage `server/config.example.php`), `VERSION`, `log/`, `sessions/` |
| `server/public-api/` | `public_html/app/api/` | nur `index.php` (lädt `iber-backend/bootstrap.php`) und `.htaccess` (alles auf `index.php`) |

- `GET /api/health` → `{"ok":true,"version":"<VERSION oder dev>"}`; `GET /api/csrf` → Token für den Header `X-CSRF-Token`.
- Jede Änderung (POST / PUT / PATCH / DELETE) braucht vor dem Routing: `Origin` aus `allowed_origins`, `Content-Type: application/json`
  und das CSRF-Token der Sitzung (sonst 403 / 415). Unbekannter Pfad = 404 JSON, Fehler = 500 JSON ohne Details (Details nur in `log/`).
- Jede Antwort: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, CSP `default-src 'none'`.
- `php server/bin/check-env.php` prüft PHP ≥ 8.4, pdo_mysql, sodium, openssl, mbstring, intl und Argon2id (Exit 1, wenn etwas fehlt).
- Lokal ansehen: Ordner wie oben anlegen und `php -S 127.0.0.1:8090 -t <public_html/app> <public_html/app/api/index.php>`.

Hochladen (BACKEND-3aW): ein zweites FTP-Konto, nur auf `iber-backend/` beschränkt (DirectAdmin → Konten FTP, Verzeichnis
`/domains/i-ber.de/iber-backend`), Zugang nur lokal in `agents/backend.env` (`FTP_HOST`, `FTP_USER`, `FTP_PASS`; nie im Git, nie im Chat):

    node tools/deploy.cjs --target backend --dry-run     # zeigt, was hochgeladen würde
    node tools/deploy.cjs --target backend --upload      # lädt nur geänderte Dateien hoch, dann Vergleich + Prüfung der Live-API
    node tools/deploy.cjs --target backend --check-only  # nur Vergleich + Live-API

`server/` (ohne `public-api/`) geht mit dem Backend-Konto nach `iber-backend/`, `server/public-api/` mit dem App-Konto nach `api/`
(`.htaccess` zuerst, `index.php` zuletzt). `VERSION` schreibt das Werkzeug (Sha von `main`); `config.php` entsteht aus
`config.example.php` nur, wenn es fehlt, und wird nie überschrieben; `log/` und `sessions/` werden nie hochgeladen oder gelöscht.
Verglichen wird per Download (`iber-backend/` hat keine Web-Adresse). Vorher muss die App mit dem passenden `sw.js` live sein
(Service Worker lässt `/api/` aus), sonst Abbruch. Der Ordner `api/` auf dem Server gehört dem Backend: `--orphans` und
`--delete-orphans` ignorieren ihn, in `app/` darf es keinen Ordner `api/` geben. Nach dem Upload fragt das Werkzeug die Live-API:
`/api/health` 200 JSON (`no-store`, ohne `X-Powered-By`, richtige Version), ohne Login 401, `/api/nic` 404, POST ohne Origin 403.
