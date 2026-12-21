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
    categories?: string[];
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
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");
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
  }
  return null;
}

async function findCatalogMatch(
  db: D1Database,
  libraryId: string,
  volume: GoogleVolume
): Promise<{ status: GoogleBooksSuggestion["availability"]; match: GoogleBooksCatalogMatch | null }> {
  const info = volume.volumeInfo;
  const identifiers = [...new Set((info?.industryIdentifiers ?? [])
    .map(item => normalizeIsbn(item.identifier ?? ""))
    .filter(value => value.length === 10 || value.length === 13))];

  // ISBN is the strongest identifier. Normalize both sides in SQL so hyphens,
  // spaces, an ISBN prefix and other formatting differences do not prevent a match.
  for (const isbn of identifiers) {
    const rows = await db.prepare(`
      SELECT source_item_id, title, author, raw_json
      FROM catalog_items
      WHERE library_id = ?
        AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(UPPER(isbn), '-', ''), ' ', ''), 'ISBN', ''), ':', ''), '.', '') = ?
      LIMIT 2
    `).bind(libraryId, isbn).all<Omit<CatalogRow, "catalog_url"> & { raw_json: string }>();

    if (rows.results.length === 1) {
      const row = rows.results[0];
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
    if (rows.results.length > 1) {
      // Do not arbitrarily choose when the same ISBN occurs on multiple entries.
      return { status: "unknown", match: null };
    }
  }

  // Without an ISBN match, use exact normalized title + author as a fallback.
  const title = info?.title?.trim();
  const authors = info?.authors ?? [];
  if (title && authors.length) {
    const normalizedTitle = normalizeText(title);
    for (const author of authors.slice(0, 3)) {
      const rows = await db.prepare(`
        SELECT source_item_id, title, author, raw_json
        FROM catalog_items
        WHERE library_id = ? AND LOWER(TRIM(title)) = ? AND LOWER(TRIM(author)) = ?
        LIMIT 2
      `).bind(libraryId, normalizedTitle, normalizeText(author)).all<Omit<CatalogRow, "catalog_url"> & { raw_json: string }>();

      if (rows.results.length === 1) {
        const row = rows.results[0];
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
      if (rows.results.length > 1) return { status: "unknown", match: null };
    }
    return { status: identifiers.length ? "unknown" : "not_in_catalog", match: null };
  }

  return { status: "unknown", match: null };
}

/**
 * Finds related books through public Google Books volume searches and annotates
 * each result with a match against this library's own catalog. This uses the
 * public volumes.list endpoint, which works with an API key without user OAuth.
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

  const sourceInfo = sourceVolume.volumeInfo ?? {};
  const queries: string[] = [];
  for (const category of (sourceInfo.categories ?? []).slice(0, 2)) {
    const subject = category.split("/").map(part => part.trim()).filter(Boolean).pop();
    if (subject) queries.push("subject:" + subject);
  }
  if (source.author?.trim()) queries.push("inauthor:" + source.author.trim());
  const titleTerms = source.title
    .replace(/[“”„”‘’\'":;,.!?()[\]{}]/g, " ")
    .split(/\s+/)
    .filter(term => term.length >= 4)
    .slice(0, 4);
  if (titleTerms.length) queries.push(titleTerms.join(" "));

  const candidates = new Map<string, GoogleVolume>();
  for (const query of [...new Set(queries)]) {
    const url = new URL("https://www.googleapis.com/books/v1/volumes");
    url.searchParams.set("q", query);
    url.searchParams.set("key", apiKey);
    url.searchParams.set("maxResults", "10");
    url.searchParams.set("printType", "books");
    url.searchParams.set("orderBy", "relevance");
    url.searchParams.set("langRestrict", "de");
    const response = await googleGet<GoogleVolumesResponse>(url);
    for (const volume of response.items ?? []) {
      if (volume.id && volume.id !== sourceVolume.id) candidates.set(volume.id, volume);
    }
    if (candidates.size >= 30) break;
  }

  const suggestions: GoogleBooksSuggestion[] = [];
  const seen = new Set<string>();
  for (const volume of candidates.values()) {
    const info = volume.volumeInfo;
    if (!volume.id || !info?.title || seen.has(volume.id)) continue;
    if (normalizeText(info.title) === normalizeText(source.title)) continue;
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
