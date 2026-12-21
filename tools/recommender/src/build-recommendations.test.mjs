import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

test("generated D1 SQL has no manual transaction statements", async () => {
  const directory = await mkdtemp(join(tmpdir(), "lubukat-recommendations-"));
  try {
    const input = join(directory, "catalog.json");
    const output = join(directory, "sql");
    const item = { id: "1", title: "Wandern in den Alpen", mediaType: "Buch", subjects: ["Wandern", "Alpen"], description: "Ein Buch über Wandern in den Alpen." };
    const second = { ...item, id: "2", title: "Wandern in den Alpen – Touren" };
    await writeFile(input, JSON.stringify({ results: [
      { source_item_id: "1", raw_json: JSON.stringify(item) },
      { source_item_id: "2", raw_json: JSON.stringify(second) }
    ] }));
    const script = fileURLToPath(new URL("./build-recommendations.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [script, input, output, "test-batch", "250"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    for (const file of ["001-stage-recommendations.sql", "activate.sql"]) {
      const sql = await readFile(join(output, file), "utf8");
      assert.doesNotMatch(sql, /\b(?:BEGIN\s+TRANSACTION|COMMIT|SAVEPOINT|ROLLBACK)\b/i);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
