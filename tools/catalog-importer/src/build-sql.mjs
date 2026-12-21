import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { recommend, buildCorpusStats } from "../../recommender/src/recommender.mjs";

const input = process.argv[2] ?? "data/catalog.json";
const outputDir = process.argv[3] ?? "data/catalog-import-sql";
const batchId = process.argv[4] ?? process.env.GITHUB_RUN_ID ?? `local-${Date.now()}`;
const batchSize = Number(process.argv[5] ?? 100);
if (!/^[A-Za-z0-9_-]{1,80}$/.test(batchId)) throw new Error("Invalid batch ID.");
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) throw new Error("Batch size must be between 1 and 500.");

const snapshot = JSON.parse(await readFile(input, "utf8"));
const sourceRecords = snapshot.books ?? snapshot.records ?? [];
if (!Array.isArray(sourceRecords) || sourceRecords.length === 0) throw new Error("Catalog snapshot contains no records.");
const records = sourceRecords.filter(item => String(item.id ?? "").trim() && String(item.title ?? item.catalogTitle ?? "").trim());
if (records.length !== sourceRecords.length) {
  throw new Error(`Rejected snapshot: ${sourceRecords.length - records.length} records have no ID or title.`);
}

const sql = value => value == null ? "NULL" : "'" + String(value).replace(/'/g, "''") + "'";
const json = value => JSON.stringify(value ?? []);
const catalogStatements = records.map(item => `INSERT OR REPLACE INTO catalog_items_staging
  (batch_id, library_id, source_item_id, title, media_type, author, isbn, description, cover_url, subjects_json, systematik, raw_json)
  VALUES (${sql(batchId)}, 'ludesch', ${sql(item.id)}, ${sql(String(item.title ?? item.catalogTitle).trim())},
  ${sql(item.mediaType)}, ${sql(item.author)}, ${sql(item.isbn)}, ${sql(item.description)},
  ${sql(item.cover)}, ${sql(json(item.subjects))}, ${sql(item.systematik)}, ${sql(JSON.stringify(item))});`);

console.log(`Building recommendation lists for ${records.length} media …`);
const stats = buildCorpusStats(records);
const recommendationStatements = [];
for (let i = 0; i < records.length; i++) {
  const source = records[i];
  const matches = recommend(source, records, { limit: 10, corpusStats: stats });
  for (let rank = 0; rank < matches.length; rank++) {
    const match = matches[rank];
    recommendationStatements.push(`INSERT OR REPLACE INTO recommendations_staging
      (batch_id, library_id, source_item_id, target_item_id, position, content_score, final_score, reasons_json)
      VALUES (${sql(batchId)}, 'ludesch', ${sql(source.id)}, ${sql(match.item.id)}, ${rank + 1},
      ${Number(match.contentScore)}, ${Number(match.finalScore)}, ${sql(json(match.reasons))});`);
  }
  if ((i + 1) % 500 === 0) console.log(`Scored ${i + 1}/${records.length}`);
}

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });
let fileIndex = 0;
for (const [kind, statements] of [["catalog", catalogStatements], ["recommendations", recommendationStatements]]) {
  for (let start = 0; start < statements.length; start += batchSize) {
    const chunk = statements.slice(start, start + batchSize);
    const file = `${String(++fileIndex).padStart(3, "0")}-stage-${kind}.sql`;
    await writeFile(`${outputDir}/${file}`, ["BEGIN TRANSACTION;", ...chunk, "COMMIT;"].join("\n") + "\n");
  }
}

const activate = [
  "BEGIN TRANSACTION;",
  `INSERT INTO catalog_import_guard (batch_id, valid)
   SELECT ${sql(batchId)}, CASE WHEN
     (SELECT COUNT(*) FROM catalog_items_staging WHERE batch_id = ${sql(batchId)} AND library_id = 'ludesch') = ${catalogStatements.length}
     AND
     (SELECT COUNT(*) FROM recommendations_staging WHERE batch_id = ${sql(batchId)} AND library_id = 'ludesch') = ${recommendationStatements.length}
   THEN 1 ELSE 0 END;`,
  "DELETE FROM recommendations WHERE library_id = 'ludesch';",
  "DELETE FROM catalog_items WHERE library_id = 'ludesch';",
  `INSERT INTO catalog_items
    (library_id, source_item_id, title, media_type, author, isbn, description, cover_url, subjects_json, systematik, raw_json)
   SELECT library_id, source_item_id, title, media_type, author, isbn, description, cover_url, subjects_json, systematik, raw_json
   FROM catalog_items_staging WHERE batch_id = ${sql(batchId)} AND library_id = 'ludesch';`,
  `INSERT INTO recommendations
    (library_id, source_item_id, target_item_id, position, content_score, final_score, reasons_json)
   SELECT library_id, source_item_id, target_item_id, position, content_score, final_score, reasons_json
   FROM recommendations_staging WHERE batch_id = ${sql(batchId)} AND library_id = 'ludesch';`,
  `DELETE FROM catalog_items_staging WHERE batch_id = ${sql(batchId)};`,
  `DELETE FROM recommendations_staging WHERE batch_id = ${sql(batchId)};`,
  `DELETE FROM catalog_import_guard WHERE batch_id = ${sql(batchId)};`,
  "COMMIT;"
].join("\n") + "\n";
await writeFile(`${outputDir}/activate.sql`, activate);
console.log(JSON.stringify({
  batchId,
  catalogRows: catalogStatements.length,
  recommendationRows: recommendationStatements.length,
  activationFile: `${outputDir}/activate.sql`,
  stageChunks: fileIndex
}, null, 2));
