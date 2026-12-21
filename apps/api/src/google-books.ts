export interface GoogleBooksSource {
  title: string;
  author: string | null;
  isbn: string | null;
}

export interface GoogleBooksCatalogMatch {
  id: string;
  title: string;
  author: string | null;
  catalogUrl: string | null;
}

export interface GoogleBooksSuggestion {
  id: string;
  title: string;
  authors: string[];
  description: string | null;
  publishedDate: string | null;
  thumbnail: string | null;
  infoLink: string | null;
  availability: "in_catalog" | "not_in_catalog" | "unknown";
  catalogMatch: GoogleBooksCatalogMatch | null;
}

interface GoogleVolume {
  id?: string;
  volumeInfo?: {
    title?: string;
    authors?: string[];
    description?: string;
    publishedDate?: string;
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    infoLink?: string;
    industryIdentifiers?: { type?: string; identifier?: string }[];
  };
}

interface GoogleVolumesResponse {
  items?: GoogleVolume[];
}

interface CatalogRow {
  source_item_id: string;
  title: string;
  author: string | null;
  catalog_url: string | null;
}

function normalizeIsbn(value: string): string {
  return value.toUpperCase().replace(/[^0-9X]/g, "");
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\\s+/g, " ").toLocaleLowerCase("de");
}

function safeCatalogUrl(rawJson: string): string | null {
  try {
    const url = (JSON.parse(rawJson) as { url?: unknown }).url;
    return typeof url === "string" &&
      url.startsWith("https://ludesch.litkatalog.eu/litterare/manDetail/")
      ? url
      : null;
  } catch {
    return null;
  }
}

async function googleGet<T>(url: URL): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Google Books API antwortete mit HTTP ${response.status}.`);
  }
  return await response.json() as T;
}

async function findGoogleVolume(
  source: GoogleBooksSource,
  apiKey: string
): Promise<GoogleVolume | null> {
  const queries: string[] = [];
  const isbn = source.isbn ? normalizeIsbn(source.isbn) : "";
  if (isbn) queries.push(`isbn:${isbn}`);
  const title = source.title.trim();
  const author = source.author?.trim();
  if (title && author) queries.push(`intitle:${title} inauthor:${author}`);
  if (!queries.length && title) queries.push(title);

  for (const query of queries) {
    const url = new URL("https://www.googleapis.com/books/v1/volumes");
    url.searchParams.set("q", query);
    url.searchParams.set("key", apiKey);
    url.searchParams.set("maxResults", "10");
    url.searchParams.set("printType", "books");
    const result = await googleGet<GoogleVolumesResponse>(url);
    const candidates = result.items ?? [];
    const exact = candidates.find(volume => {
      const info = volume.volumeInfo;
      if (!info?.title) return false;
      const identifiers = (info.industryIdentifiers ?? []).map(item =>
        normalizeIsbn(item.identifier ?? "")
      );
      if (isbn && identifiers.includes(isbn)) return true;
      return normalizeText(info.title) === normalizeText(source.title) &&
        (!author || (info.authors ?? []).some(name =>
          normalizeText(name) === normalizeText(author)
        ));
    });
    if (exact) return exact;
    if (!isbn && candidates.length === 1) return candidates[0];
  }
  return null;
}

async function findCatalogMatch(
  db: D1Database,
  libraryId: string,
  volume: GoogleVolume
): Promise<{ status: GoogleBooksSuggestion["availability"]; match: GoogleBooksCatalogMatch | null }> {
  const info = volume.volumeInfo;
  const identifiers = (info?.industryIdentifiers ?? [])
    .map(item => normalizeIsbn(item.identifier ?? ""))
    .filter(value => value.length === 10 || value.length === 13);

  if (identifiers.length) {
    const placeholders = identifiers.map(() => "?").join(", ");
    const row = await db.prepare(`
      SELECT source_item_id, title, author, raw_json
      FROM catalog_items
      WHERE library_id = ?
        AND REPLACE(REPLACE(REPLACE(UPPER(isbn), '-', ''), ' ', ''), 'ISBN', '')
          IN (${placeholders})
      LIMIT 1
    `).bind(libraryId, ...identifiers).first<Omit<CatalogRow, "catalog_url"> & { raw_json: string }>();
    if (row) {
      return {
        status: "in_catalog",
        match: {
          id: row.source_item_id,
          title: row.title,
          author: row.author,
          catalogUrl: safeCatalogUrl(row.raw_json)
        }
      };
    }
  }

  const title = info?.title?.trim();
  const authors = info?.authors ?? [];
  if (title && authors.length) {
    for (const author of authors.slice(0, 3)) {
      const row = await db.prepare(`
        SELECT source_item_id, title, author, raw_json
        FROM catalog_items
        WHERE library_id = ? AND title = ? COLLATE NOCASE AND author = ? COLLATE NOCASE
        LIMIT 1
      `).bind(libraryId, title, author).first<Omit<CatalogRow, "catalog_url"> & { raw_json: string }>();
      if (row) {
        return {
          status: "in_catalog",
          match: {
            id: row.source_item_id,
            title: row.title,
            author: row.author,
            catalogUrl: safeCatalogUrl(row.raw_json)
          }
        };
      }
    }
    return { status: "not_in_catalog", match: null };
  }

  return { status: "unknown", match: null };
}

/**
 * Fetches Google Books' book-to-book associations and annotates each result
 * with a match against this library's own catalog.
 */
export async function getGoogleBooksRecommendations(
  db: D1Database,
  libraryId: string,
  source: GoogleBooksSource,
  apiKey: string,
  excludedCatalogIds: Set<string>
): Promise<GoogleBooksSuggestion[]> {
  const sourceVolume = await findGoogleVolume(source, apiKey);
  if (!sourceVolume?.id) return [];

  const url = new URL(`https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(sourceVolume.id)}/associated`);
  url.searchParams.set("association", "end-of-volume");
  url.searchParams.set("locale", "de_AT");
  url.searchParams.set("maxAllowedMaturityRating", "not-mature");
  url.searchParams.set("key", apiKey);
  const response = await googleGet<GoogleVolumesResponse>(url);

  const suggestions: GoogleBooksSuggestion[] = [];
  const seen = new Set<string>();
  for (const volume of response.items ?? []) {
    const info = volume.volumeInfo;
    if (!volume.id || !info?.title || seen.has(volume.id)) continue;
    seen.add(volume.id);

    const catalog = await findCatalogMatch(db, libraryId, volume);
    if (catalog.match && excludedCatalogIds.has(catalog.match.id)) continue;

    suggestions.push({
      id: volume.id,
      title: info.title,
      authors: info.authors ?? [],
      description: info.description ?? null,
      publishedDate: info.publishedDate ?? null,
      thumbnail: info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail ?? null,
      infoLink: info.infoLink ?? null,
      availability: catalog.status,
      catalogMatch: catalog.match
    });
  }
  return suggestions;
}
