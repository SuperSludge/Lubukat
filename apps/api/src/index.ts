import { Hono } from "hono";
import { cors } from "hono/cors";
import { getGoogleBooksRecommendations } from "./google-books";

interface Env { DB: D1Database; GOOGLE_BOOKS_API_KEY?: string }
interface CatalogRow {
  library_id: string; source_item_id: string; title: string; media_type: string | null;
  author: string | null; isbn: string | null; description: string | null; cover_url: string | null;
  subjects_json: string; systematik: string | null; raw_json: string;
}
const app = new Hono<{ Bindings: Env }>();
app.use("/api/*", cors({ origin: "*" }));

app.get("/api/health", (c) => c.json({ status: "ok", service: "lubukat-api" }));

async function activeLibrary(db: D1Database, id: string | undefined) {
  if (!id) return null;
  return db.prepare("SELECT id, name FROM libraries WHERE id = ? AND enabled = 1")
    .bind(id).first<{id:string;name:string}>();
}
function literaCatalogUrl(rawJson: string): string | null {
  try {
    const raw = JSON.parse(rawJson) as { url?: unknown };
    return typeof raw.url === "string" &&
      raw.url.startsWith("https://ludesch.litkatalog.eu/litterare/manDetail/")
      ? raw.url
      : null;
  } catch {
    return null;
  }
}
function parseRow(row: CatalogRow) {
  const raw = JSON.parse(row.raw_json);
  return { ...raw, id: row.source_item_id, title: row.title, mediaType: row.media_type,
    author: row.author, isbn: row.isbn, description: row.description,
    cover: row.cover_url, catalogUrl: literaCatalogUrl(row.raw_json),
    subjects: JSON.parse(row.subjects_json), systematik: row.systematik };
}

app.get("/api/catalog/search", async (c) => {
  const libraryId = c.req.query("library");
  const q = c.req.query("q")?.trim();
  if (!q || q.length < 2) return c.json({ error: "Suchbegriff muss mindestens 2 Zeichen lang sein." }, 400);
  const library = await activeLibrary(c.env.DB, libraryId);
  if (!library) return c.json({ error: "Bücherei nicht gefunden." }, 404);
  const term = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const result = await c.env.DB.prepare(`
    SELECT source_item_id AS id, title, media_type AS mediaType, author, isbn,
      cover_url AS cover, raw_json AS rawJson
    FROM catalog_items
    WHERE library_id = ? AND (title LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
    ORDER BY CASE WHEN title LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, title COLLATE NOCASE
    LIMIT 30
  `).bind(libraryId, term, term, term, term).all();
  const items = result.results.map((row: Record<string, unknown>) => {
    const { rawJson, ...item } = row;
    return { ...item, catalogUrl: literaCatalogUrl(String(rawJson ?? "{}")) };
  });
  return c.json({ library, items });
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
      c.isbn, c.cover_url AS cover, c.raw_json AS rawJson, r.content_score AS contentScore,
      r.final_score AS finalScore, r.position, r.reasons_json AS reasonsJson, r.match_json AS matchJson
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
  const recommendations = result.results.map((row: Record<string, unknown>) => {
    return {
      item: {
        id: row.id, title: row.title, mediaType: row.mediaType, author: row.author,
        isbn: row.isbn, cover: row.cover,
        catalogUrl: literaCatalogUrl(String(row.rawJson ?? "{}"))
      },
      contentScore: row.contentScore, finalScore: row.finalScore,
      reasons: JSON.parse(String(row.reasonsJson ?? "[]")),
      match: JSON.parse(String(row.matchJson ?? "{}"))
    };
  });
  return c.json({ library, source, recommendations });
});

app.get("/api/google-books/recommendations", async (c) => {
  const libraryId = c.req.query("library");
  const itemId = c.req.query("itemId");
  const library = await activeLibrary(c.env.DB, libraryId);
  if (!library) return c.json({ error: "Bücherei nicht gefunden." }, 404);
  if (!itemId) return c.json({ error: "itemId fehlt." }, 400);

  const source = await c.env.DB.prepare(`
    SELECT title, author, isbn FROM catalog_items
    WHERE library_id = ? AND source_item_id = ?
  `).bind(libraryId, itemId).first<{ title: string; author: string | null; isbn: string | null }>();
  if (!source) return c.json({ error: "Medium nicht gefunden." }, 404);

  if (!c.env.GOOGLE_BOOKS_API_KEY) {
    return c.json({ configured: false, recommendations: [] });
  }

  try {
    const existing = await c.env.DB.prepare(`
      SELECT target_item_id FROM recommendations
      WHERE library_id = ? AND source_item_id = ?
    `).bind(libraryId, itemId).all<{ target_item_id: string }>();
    const excludedCatalogIds = new Set([
      itemId,
      ...existing.results.map(row => row.target_item_id)
    ]);
    const recommendations = await getGoogleBooksRecommendations(
      c.env.DB, libraryId!, source, c.env.GOOGLE_BOOKS_API_KEY, excludedCatalogIds
    );
    return c.json({ configured: true, recommendations });
  } catch (error) {
    console.error("Google Books recommendation request failed", error);
    return c.json({ error: "Google-Books-Vorschläge konnten derzeit nicht geladen werden." }, 502);
  }
});

app.notFound((c) => c.json({ error: "Route nicht gefunden." }, 404));
app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "Interner Serverfehler." }, 500);
});
export default app;
