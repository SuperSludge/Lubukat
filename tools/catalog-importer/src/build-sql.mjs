import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { recommend, buildCorpusStats } from "../../recommender/src/recommender.mjs";

const input = process.argv[2] ?? "data/catalog.json";
const outputDir = process.argv[3] ?? "data/catalog-import-sql";
const batchSize = Number(process.argv[4] ?? 100);
const snapshot = JSON.parse(await readFile(input, "utf8"));
const records = snapshot.books ?? snapshot.records ?? [];
if (!Array.isArray(records) || records.length === 0) throw new Error("Catalog snapshot contains no books.");

const sql = value => value == null ? "NULL" : "'" + String(value).replace(/'/g, "''") + "'";
const json = value => JSON.stringify(value ?? []);
const catalogStatements = [];
for (const item of records) {
  const id = String(item.id ?? "");
  const title = String(item.title ?? item.catalogTitle ?? "").trim();
  if (!id || !title) continue;
  catalogStatements.push(`INSERT OR REPLACE INTO catalog_items
    (library_id, source_item_id, title, media_type, author, isbn, description, cover_url, subjects_json, systematik, raw_json)
    VALUES ('ludesch', ${sql(id)}, ${sql(title)}, ${sql(item.mediaType)}, ${sql(item.author)},
    ${sql(item.isbn)}, ${sql(item.description)}, ${sql(item.cover)}, ${sql(json(item.subjects))},
    ${sql(item.systematik)}, ${sql(JSON.stringify(item))});`);
}

console.log(`Building recommendation lists for ${records.length} media …`);
const stats = buildCorpusStats(records);
const recommendationStatements = [];
for (let i = 0; i < records.length; i++) {
  const source = records[i];
  const matches = recommend(source, records, { limit: 10, corpusStats: stats });
  for (let rank = 0; rank < matches.length; rank++) {
    const match = matches[rank];
    recommendationStatements.push(`INSERT OR REPLACE INTO recommendations
      (library_id, source_item_id, target_item_id, position, content_score, final_score, reasons_json)
      VALUES ('ludesch', ${sql(source.id)}, ${sql(match.item.id)}, ${rank + 1},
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
    if (kind === "catalog" && start === 0) {
      chunk.unshift("DELETE FROM recommendations WHERE library_id = 'ludesch';");
      chunk.unshift("DELETE FROM catalog_items WHERE library_id = 'ludesch';");
    }
    const file = `${String(++fileIndex).padStart(3, "0")}-${kind}.sql`;
    await writeFile(`${outputDir}/${file}`, ["BEGIN TRANSACTION;", ...chunk, "COMMIT;"].join("\n") + "\n");
  }
}
console.log(`Prepared ${catalogStatements.length} catalog rows and ${recommendationStatements.length} recommendations in ${outputDir}`);
