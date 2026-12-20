# LITTERAre Extractor

Eigenständiges TypeScript-Tool zur Untersuchung und späteren Extraktion des öffentlichen LITTERAre-Katalogs für Ludera.

Das Tool ist nicht an GitHub Actions gebunden. Es läuft mit Node.js auf jeder geeigneten Plattform. GitHub Actions dient zunächst nur als bequem ausführbare Umgebung.

## Aktueller Stand

Der erste Schritt untersucht die Suchseite und gibt technische Metadaten aus:

- HTTP-Status und finale URL
- Seitentitel und Überschriften
- Suchformulare und deren Felder
- Tabellen- und Linkstruktur
- mögliche Pagination-Links

Es werden noch keine vollständigen Buchdatensätze gesammelt. Zuerst müssen wir die tatsächliche Such- und Detailseitenstruktur verstehen.

## Lokal ausführen

Voraussetzung: Node.js 22 oder neuer.

```bash
npm install
npm run typecheck
npm run inspect
```

## Über GitHub Actions ausführen

Im Repository unter **Actions → Inspect LITTERAre catalog → Run workflow** starten.

Der Workflow liest nur die öffentliche Suchseite aus. Er benötigt keine Zugangsdaten und schreibt keine Katalogdaten ins Repository.

## Nächste Schritte

1. Suchformular und Pagination anhand des Inspektionslaufs verstehen.
2. Einen einzelnen Suchtreffer und dessen Detailseite untersuchen.
3. Parser für einen einzelnen Datensatz implementieren und validieren.
4. Erst danach die vollständige, gedrosselte Extraktion mit Checkpointing ergänzen.
