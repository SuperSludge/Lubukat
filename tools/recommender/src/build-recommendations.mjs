import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { buildCorpusStats, recommend } from "./recommender.mjs";

const input = process.argv[2] ?? "data/catalog-from-d1.json";
const outputDir = process.argv[3] ?? "data/recommendation-sql";
const batchId = process.argv[4] ?? process.env.GITHUB_RUN_ID ?? `local-${Date.now()}`;
const batchSize = Number(process.argv[5] ?? 250);
if (!/^[A-Za-z0-9_-]{1,80}$/.test(batchId)) throw new Error("Invalid batch ID.");
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) throw new Error("Batch size must be between 1 and 500.");

const raw = await readFile(input, "utf8");
let parsed;
try { parsed = JSON.parse(raw); }
catch { throw new Error("D1 query output is not valid JSON. Refusing to calculate recommendations."); }

function findRows(value) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findRows(entry);
      if (found) return found;
    }
  } else if (value && typeof value === "object") {
    if (Array.isArray(value.results) && (value.results.length === 0 || ("raw_json" in (value.results[0] ?? {})))) return value.results;
    for (const child of Object.values(value)) {
      const found = findRows(child);
      if (found) return found;
    }
  }
  return null;
}
const rows = findRows(parsed);
if (!rows || rows.length === 0) throw new Error("D1 query returned no catalog rows or an unknown JSON shape.");
const records = rows.map(row => {
  const item = JSON.parse(row.raw_json);
  item.id = String(row.source_item_id);
  return item;
});
if (new Set(records.map(item => item.id)).size !== records.length) throw new Error("D1 catalog contains duplicate item IDs.");

const sql = value => value == null ? "NULL" : "'" + String(value).replace(/'/g, "''") + "'";
const statements = [];
console.log(`Calculating recommendations for ${records.length} catalog items …`);
const stats = buildCorpusStats(records);
for (let i = 0; i < records.length; i++) {
  const source = records[i];
  const matches = recommend(source, records, { limit: 10, corpusStats: stats });
  for (let rank = 0; rank < matches.length; rank++) {
    const match = matches[rank];
    statements.push(`INSERT INTO recommendations_staging
      (batch_id, library_id, source_item_id, target_item_id, position, content_score, final_score, reasons_json, match_json)
      VALUES (${sql(batchId)}, 'ludesch', ${sql(source.id)}, ${sql(match.item.id)}, ${rank + 1},
      ${Number(match.contentScore)}, ${Number(match.finalScore)}, ${sql(JSON.stringify(match.reasons ?? []))}, ${sql(JSON.stringify({ components: match.components ?? {}, details: match.matchDetails ?? {}, sameMediaType: Boolean(match.sameMediaType) }))});`);
  }
  if ((i + 1) % 500 === 0) console.log(`Scored ${i + 1}/${records.length}`);
}

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });
if (statements.length === 0) {
  await writeFile(`${outputDir}/000-stage-recommendations.sql`, "-- No recommendation rows for this catalog.\\n");
}
for (let start = 0; start < statements.length; start += batchSize) {
  const chunk = statements.slice(start, start + batchSize);
  const file = `${String(Math.floor(start / batchSize) + 1).padStart(3, "0")}-stage-recommendations.sql`;
  await writeFile(`${outputDir}/${file}`, chunk.join("\n") + "\n");
}
const activate = [
  `INSERT INTO catalog_import_guard (batch_id, valid)
   SELECT ${sql(batchId)}, CASE WHEN
     (SELECT COUNT(*) FROM recommendations_staging WHERE batch_id = ${sql(batchId)} AND library_id = 'ludesch') = ${statements.length}
   THEN 1 ELSE 0 END;`,
  "DELETE FROM recommendations WHERE library_id = 'ludesch';",
  `INSERT INTO recommendations
    (library_id, source_item_id, target_item_id, position, content_score, final_score, reasons_json, match_json)
   SELECT library_id, source_item_id, target_item_id, position, content_score, final_score, reasons_json, match_json
   FROM recommendations_staging WHERE batch_id = ${sql(batchId)} AND library_id = 'ludesch';`,
  `DELETE FROM recommendations_staging WHERE batch_id = ${sql(batchId)};`,
  `DELETE FROM catalog_import_guard WHERE batch_id = ${sql(batchId)};`,
].join("\n") + "\n";
await writeFile(`${outputDir}/activate.sql`, activate);
console.log(JSON.stringify({ batchId, catalogItems: records.length, recommendationRows: statements.length, stageChunks: Math.ceil(statements.length / batchSize), activationFile: `${outputDir}/activate.sql` }, null, 2));
