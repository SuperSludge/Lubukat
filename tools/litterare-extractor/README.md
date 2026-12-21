# LITTERAre Extractor

Eigenständiges TypeScript-Tool zur Untersuchung und späteren Extraktion des öffentlichen LITTERAre-Katalogs für Lubukat. Es läuft mit Node.js 22 oder neuer; GitHub Actions ist nur die Ausführungsumgebung.

## Befehle

```bash
npm install
npm run typecheck
npm run inspect
npm run sample -- "Internet" 3
npm run catalog-sample -- "0,252,504" 2
```

- `inspect`: untersucht Suchformular, Trefferanzahl und Detail-Links.
- `sample`: führt eine Stichwortsuche aus und liest maximal 10 Treffer samt Detailseiten.
- `catalog-sample`: liest Stichproben von angegebenen Katalogseiten (z. B. erste, mittlere und letzte Seite); maximal 5 Datensätze je Seite.
- Die Ausgabe erfolgt als JSON auf stdout; es werden keine Katalogdaten committet.

## GitHub Actions

Unter **Actions → Inspect LITTERAre catalog → Run workflow** starten. Suchbegriff und Anzahl der Detailseiten (1–10) sind einstellbar. Zusätzlich werden zwei Datensätze von Seite 0, 252 und 504 gelesen, damit die Stichprobe nicht nur die erste Katalogseite abbildet. Zwischen Abrufen liegt eine kurze Pause.

Dies ist eine technische Stichprobe, kein vollständiger Katalogexport. Vor einem vollständigen Export müssen Berechtigung, Abrufrate und der Umgang mit urheberrechtlich geschützten Beschreibungen geklärt werden. Zugangsdaten gehören ausschließlich in serverseitige Secrets.
