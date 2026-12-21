# Lubukat – Architekturentscheidung (PoC)

## Ziel

Die erste lauffähige Version bildet den vollständigen Weg vom Katalogimport bis zur Empfehlung ab: Katalog durchsuchen, Medium auswählen und passende Medien aus derselben Bücherei empfehlen.

## Architektur

- **Frontend:** Angular als eigenständige Webanwendung.
- **API:** Cloudflare Worker mit Hono.
- **Datenbank:** Cloudflare D1 (SQLite).
- **Import:** separater Node.js-Prozess bzw. GitHub-Actions-Workflow; niemals im Request-Pfad.
- **Katalogquelle:** LITTERAre für die Bücherei Ludesch.

Die Empfehlungskomponente bleibt zunächst die vorhandene deterministische Content-based-Implementierung unter `tools/recommender`. Sie wird nicht vor dem ersten manuellen End-to-End-Test neu abgestimmt.

## Mehrere Büchereien

Das Datenmodell ist von Anfang an mandantenfähig:

- Tabelle `libraries` mit stabilem technischen Schlüssel.
- Jedes Medium gehört genau einer Bücherei.
- Eindeutigkeit eines Quell-Datensatzes gilt je Bücherei: `(library_id, source_item_id)`.
- Alle API-Abfragen und Empfehlungen sind zwingend auf eine Bücherei eingeschränkt.
- Unbekannte oder deaktivierte Büchereien liefern `404`.

Für den PoC wird ausschließlich `ludesch` angelegt. Das Frontend übermittelt die ID zentral aus seiner Konfiguration; eine Bücherei-Auswahl gibt es noch nicht.

Beispiel: `GET /api/catalog/search?library=ludesch&q=Harry`.

## API

- `GET /api/health`
- `GET /api/catalog/search?library=ludesch&q=...`
- `GET /api/catalog/items/:id?library=ludesch`
- `GET /api/recommendations?library=ludesch&itemId=...`

## Bewusste Grenzen des PoC

Kein Login, keine Personalisierung, keine Ausleihhistorie und noch keine Live-Verfügbarkeit. Es gibt keine generische Provider-Abstraktion: der bestehende LITTERAre-Importer bleibt LITTERAre-spezifisch.

## Empfehlungen

Die Medienart des Ausgangsmediums wird sichtbar angezeigt. Die bestehende Empfehlungslogik erhält zunächst unverändert den vollständigen Katalog derselben Bücherei. Die Medienart wird derzeit als Bonus berücksichtigt; die fachliche Priorisierung (gleiche Medienart zuerst, andere Medienarten ergänzend) wird nach manuellen Tests gezielt bewertet und gegebenenfalls angepasst.

## Betrieb und Sicherheit

LITTERAre-Zugangsdaten gehören ausschließlich in serverseitige Secrets. Sie dürfen weder in Angular noch in Git eingecheckt werden. Der Katalogimport ist ein separater Prozess. Die D1-Datenbank enthält einen Bücherei-Schlüssel auf jedem Katalogdatensatz.
