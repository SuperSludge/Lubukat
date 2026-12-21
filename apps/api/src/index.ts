import { Hono } from "hono";
import { cors } from "hono/cors";
import { recommend, buildCorpusStats } from "../../../tools/recommender/src/recommender.mjs";

interface Env { DB: D1Database }
interface CatalogRow {
  library_id: string; source_item_id: string; title: string; media_type: string | null;
  author: string | null; isbn: string | null; description: string | null; cover_url: string | null;
  subjects_json: string; systematik: string | null; raw_json: string;
}
const app = new Hono<{ Bindings: Env }>();
app.use("/api/*", cors({ origin: "*" }));

app.get("/api/health", (c) => c.json({ status: "ok", service: "ludera-api" }));

async function activeLibrary(db: D1Database, id: string | undefined) {
  if (!id) return null;
  return db.prepare("SELECT id, name FROM libraries WHERE id = ? AND enabled = 1").bind(id).first<{id:string;name:string}>();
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

  const [sourceRow, rows] = await Promise.all([
    c.env.DB.prepare("SELECT * FROM catalog_items WHERE library_id = ? AND source_item_id = ?")
      .bind(libraryId, itemId).first<CatalogRow>(),
    c.env.DB.prepare("SELECT * FROM catalog_items WHERE library_id = ?").bind(libraryId).all<CatalogRow>()
  ]);
  if (!sourceRow) return c.json({ error: "Medium nicht gefunden." }, 404);
  const catalog = rows.results.map(parseRow);
  const source = catalog.find(item => String(item.id) === itemId)!;
  const stats = buildCorpusStats(catalog);
  const recommendations = recommend(source, catalog, { limit: 10, corpusStats: stats });
  return c.json({ library, source, recommendations });
});

app.notFound((c) => c.json({ error: "Route nicht gefunden." }, 404));
app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "Interner Serverfehler." }, 500);
});
export default app;
