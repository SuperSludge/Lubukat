import { readFile, writeFile } from "node:fs/promises";

const input = process.argv[2] ?? "data/catalog.json";
const output = process.argv[3] ?? "data/catalog-import.sql";
const snapshot = JSON.parse(await readFile(input, "utf8"));
const records = snapshot.books ?? snapshot.records ?? [];
if (!Array.isArray(records) || records.length === 0) throw new Error("Catalog snapshot contains no books.");

const sql = value => value == null ? "NULL" : "'" + String(value).replace(/'/g, "''") + "'";
const json = value => JSON.stringify(value ?? []);
const statements = ["PRAGMA foreign_keys = ON;", "BEGIN TRANSACTION;"];
for (const item of records) {
  const id = String(item.id ?? "");
  const title = String(item.title ?? item.catalogTitle ?? "").trim();
  if (!id || !title) continue;
  statements.push(`INSERT OR REPLACE INTO catalog_items
    (library_id, source_item_id, title, media_type, author, isbn, description, cover_url, subjects_json, systematik, raw_json)
    VALUES ('ludesch', ${sql(id)}, ${sql(title)}, ${sql(item.mediaType)}, ${sql(item.author)},
    ${sql(item.isbn)}, ${sql(item.description)}, ${sql(item.cover)}, ${sql(json(item.subjects))},
    ${sql(item.systematik)}, ${sql(JSON.stringify(item))});`);
}
statements.push("COMMIT;");
await writeFile(output, statements.join("\n") + "\n");
console.log(`Prepared SQL for ${records.length} catalog records: ${output}`);
