# Lokales Setup und erster D1-Import

## Voraussetzungen

- Node.js 22+
- Cloudflare-Konto und Wrangler-Anmeldung
- Eine D1-Datenbank namens `ludera`

## API lokal

1. In `apps/api/wrangler.toml` die echte D1-Database-ID eintragen.
2. `cd apps/api && npm install`
3. `npx wrangler d1 migrations apply ludera --local`
4. `npm run dev`

## Katalog und Empfehlungen importieren

Im Repository-Root:

```bash
node tools/catalog-importer/src/build-sql.mjs data/catalog.json data/catalog-import-sql
```

Das Skript erzeugt kleine SQL-Dateien für den Katalog und die vorberechneten Empfehlungen. Die Berechnung läuft offline mit der bestehenden Empfehlungsimplementierung; der Worker muss daher nicht bei jeder Anfrage den gesamten Katalog laden und bewerten.

Anschließend die Dateien in numerischer Reihenfolge in die lokale oder Remote-D1-Datenbank importieren:

```bash
for f in data/catalog-import-sql/*.sql; do
  npx wrangler d1 execute ludera --local --file="$f"
done
```

Für die Cloudflare-Datenbank `--local` durch `--remote` ersetzen. Die Migration muss vorher angewendet sein.

## Frontend

```bash
cd apps/web
npm install
npm start
```

Vor dem Frontend-Test in `src/app/app.component.ts` `apiUrl` auf die lokale Worker-Adresse setzen (üblicherweise `http://localhost:8787`). Für den Produktivbetrieb wird die Worker-URL nach dem Deployment eingetragen.

## Mehrere Büchereien

Die API verlangt bei jeder Katalog- und Empfehlungsanfrage den Bücherei-Schlüssel. Der erste Seed ist `ludesch`. Import und Datenbank-Schema verwenden zusammengesetzte Schlüssel aus Bücherei-ID und Quell-ID.
