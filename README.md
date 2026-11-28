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
- Die Logo-Dateien in `app/img/` sind 1:1 aus `iber EYEWEAR-LENSES-2025.eps` (in Kurven) umgewandelt;
  `iber-wordmark.svg` ist dieselbe Grafik ohne Unterzeile, für die schmale Kopfleiste.

## Als App installieren (PWA)

Die App ist eine Progressive Web App: Manifest (`app/manifest.webmanifest`), Service Worker (`app/sw.js`, hält die
App offline verfügbar) und Icons aus dem originalen Logo (`app/img/icons/`, erzeugt mit `node tools/make-icons.cjs`).

Ein Service Worker läuft nur über http(s), nicht beim Öffnen als Datei:

    node tools/serve.cjs        # dann http://localhost:8080/ öffnen

Chrome/Edge bieten dann „App installieren“ an; auf iPhone/iPad in Safari „Teilen → Zum Home-Bildschirm“.
Auf einem Handy im Netzwerk braucht es HTTPS (Hosting), `localhost` gilt nur auf dem eigenen Rechner.
Wenn sich Dateien in `app/` ändern: `CACHE_NAME` in `app/sw.js` hochzählen, neue Dateien in `SHELL` eintragen
(der Test prüft, dass jede Datei aus `app/` dort steht).

## Tests

    node --test test/
