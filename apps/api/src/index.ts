import { Hono } from "hono";
import { cors } from "hono/cors";

interface Env { DB: D1Database; CATALOG_IMPORT_SECRET?: string }
interface CatalogRow {
  library_id: string; source_item_id: string; title: string; media_type: string | null;
  author: string | null; isbn: string | null; description: string | null; cover_url: string | null;
  subjects_json: string; systematik: string | null; raw_json: string;
}
const app = new Hono<{ Bindings: Env }>();
app.use("/api/*", cors({ origin: "*" }));

app.get("/api/health", (c) => c.json({ status: "ok", service: "lubukat-api" }));

// Catalog activation is executed through D1 batch(), which provides an atomic transaction.
app.post("/api/internal/catalog/activate", async (c) => {
  const secret = c.env.CATALOG_IMPORT_SECRET;
  if (!secret || c.req.header("Authorization") !== `Bearer ${secret}`) return c.json({ error: "Unauthorized" }, 401);
  const body = await c.req.json<{ batchId?: string; expectedRows?: number; snapshotId?: string }>();
  const batchId = body.batchId ?? "";
  const expectedRows = body.expectedRows;
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(batchId) || !Number.isSafeInteger(expectedRows) || (expectedRows ?? 0) < 1) return c.json({ error: "Invalid activation request" }, 400);
  const db = c.env.DB;
  try {
    await db.batch([
      db.prepare(`INSERT INTO catalog_import_guard (batch_id, valid) SELECT ?, CASE WHEN COUNT(*) = ? THEN 1 ELSE 0 END FROM catalog_items_staging WHERE batch_id = ? AND library_id = 'ludesch'`).bind(batchId, expectedRows, batchId),
      db.prepare("DELETE FROM recommendations WHERE library_id = 'ludesch'"),
      db.prepare("DELETE FROM catalog_items WHERE library_id = 'ludesch'"),
      db.prepare(`INSERT INTO catalog_items (library_id, source_item_id, title, media_type, author, isbn, description, cover_url, subjects_json, systematik, raw_json) SELECT library_id, source_item_id, title, media_type, author, isbn, description, cover_url, subjects_json, systematik, raw_json FROM catalog_items_staging WHERE batch_id = ? AND library_id = 'ludesch'`).bind(batchId),
      db.prepare("DELETE FROM catalog_items_staging WHERE batch_id = ? AND library_id = 'ludesch'").bind(batchId),
      db.prepare("DELETE FROM catalog_import_guard WHERE batch_id = ?").bind(batchId)
    ]);
    return c.json({ ok: true, batchId, snapshotId: body.snapshotId ?? null, activatedRows: expectedRows });
  } catch (error) {
    console.error("Catalog activation failed", error);
    return c.json({ error: "Catalog activation failed; previous active catalog was preserved." }, 500);
  }
});


async function activeLibrary(db: D1Database, id: string | undefined) {
  if (!id) return null;
  return db.prepare("SELECT id, name FROM libraries WHERE id = ? AND enabled = 1")
    .bind(id).first<{id:string;name:string}>();
}
function parseRow(row: CatalogRow) {
  const raw = JSON.parse(row.raw_json);
  return { ...raw, id: row.source_item_id, title: row.title, mediaType: row.media_type,
    author: row.author, isbn: row.isbn, description: row.description,
    cover: row.cover_url, subjects: JSON.parse(row.subjects_json), systematik: row.systematik };
}

app.get("/api/catalog/search", async (c) => {
  const libraryId = c.req.query("library");
  const q = c.req.query("q")?.trim();
  if (!q || q.length < 2) return c.json({ error: "Suchbegriff muss mindestens 2 Zeichen lang sein." }, 400);
  const library = await activeLibrary(c.env.DB, libraryId);
  if (!library) return c.json({ error: "Bücherei nicht gefunden." }, 404);
  const term = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const result = await c.env.DB.prepare(`
    SELECT source_item_id AS id, title, media_type AS mediaType, author, isbn, cover_url AS cover
    FROM catalog_items
    WHERE library_id = ? AND (title LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
    ORDER BY CASE WHEN title LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, title COLLATE NOCASE
    LIMIT 30
  `).bind(libraryId, term, term, term, term).all();
  return c.json({ library, items: result.results });
});

app.get("/api/catalog/items/:id", async (c) => {
  const libraryId = c.req.query("library");
  const library = await activeLibrary(c.env.DB, libraryId);
  if (!library) return c.json({ error: "Bücherei nicht gefunden." }, 404);
  const row = await c.env.DB.prepare("SELECT * FROM catalog_items WHERE library_id = ? AND source_item_id = ?")
    .bind(libraryId, c.req.param("id")).first<CatalogRow>();
  if (!row) return c.json({ error: "Medium nicht gefunden." }, 404);
  return c.json({ library, item: parseRow(row) });
});

app.get("/api/recommendations", async (c) => {
  const libraryId = c.req.query("library");
  const itemId = c.req.query("itemId");
  const library = await activeLibrary(c.env.DB, libraryId);
  if (!library) return c.json({ error: "Bücherei nicht gefunden." }, 404);
  if (!itemId) return c.json({ error: "itemId fehlt." }, 400);
  const result = await c.env.DB.prepare(`
    SELECT c.source_item_id AS id, c.title, c.media_type AS mediaType, c.author,
      c.isbn, c.cover_url AS cover, r.content_score AS contentScore,
      r.final_score AS finalScore, r.position, r.reasons_json AS reasonsJson
    FROM recommendations r
    JOIN catalog_items c ON c.library_id = r.library_id AND c.source_item_id = r.target_item_id
    WHERE r.library_id = ? AND r.source_item_id = ?
    ORDER BY r.position
  `).bind(libraryId, itemId).all();
  const source = await c.env.DB.prepare(`
    SELECT source_item_id AS id, title, media_type AS mediaType, author, isbn,
      cover_url AS cover, description
    FROM catalog_items WHERE library_id = ? AND source_item_id = ?
  `).bind(libraryId, itemId).first();
  if (!source) return c.json({ error: "Medium nicht gefunden." }, 404);
  const recommendations = result.results.map((row: Record<string, unknown>) => ({
    item: { id: row.id, title: row.title, mediaType: row.mediaType, author: row.author, isbn: row.isbn, cover: row.cover },
    contentScore: row.contentScore, finalScore: row.finalScore,
    reasons: JSON.parse(String(row.reasonsJson ?? "[]"))
  }));
  return c.json({ library, source, recommendations });
});

app.notFound((c) => c.json({ error: "Route nicht gefunden." }, 404));
app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "Interner Serverfehler." }, 500);
});
export default app;
