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

export interface CatalogMatchDiagnostic {
  reason: string;
  message: string;
  isbnChecks: { isbn: string; matchCount: number; matches: { id: string; title: string; author: string | null; isbn: string | null }[] }[];
  titleAuthorCheck: { title: string; authors: string[]; matchCount: number; matches: { id: string; title: string; author: string | null; isbn: string | null }[] } | null;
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
  catalogDiagnostic: CatalogMatchDiagnostic | null;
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
  isbn?: string | null;
  catalog_url: string | null;
}

function normalizeIsbn(value: string): string {
  return value.toUpperCase().replace(/[^0-9X]/g, "");
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");
}

function normalizeCatalogTitle(value: string): string {
  return normalizeText(value)
    .replace(/^\s*\d+\s*\/\s*/, "")
    .replace(/[’‘'"`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function normalizeAuthor(value: string): string {
  return normalizeText(value)
    .replace(/[,;]/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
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

  let successfulQueries = 0;
  let lastError: unknown = null;
  for (const query of queries) {
    const url = new URL("https://www.googleapis.com/books/v1/volumes");
    url.searchParams.set("q", query);
    url.searchParams.set("key", apiKey);
    url.searchParams.set("maxResults", "10");
    url.searchParams.set("printType", "books");
    let result: GoogleVolumesResponse;
    try {
      result = await googleGet<GoogleVolumesResponse>(url);
      successfulQueries++;
    } catch (error) {
      lastError = error;
      console.warn("Google Books source lookup failed; trying the next query.", error);
      continue;
    }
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
  if (successfulQueries === 0 && lastError) throw lastError;
  return null;
}

async function findCatalogMatch(
  db: D1Database,
  libraryId: string,
  volume: GoogleVolume
): Promise<{
  status: GoogleBooksSuggestion["availability"];
  match: GoogleBooksCatalogMatch | null;
  diagnostic: CatalogMatchDiagnostic | null;
}> {
  const info = volume.volumeInfo;
  const identifiers = [...new Set((info?.industryIdentifiers ?? [])
    .map(item => normalizeIsbn(item.identifier ?? ""))
    .filter(value => value.length === 10 || value.length === 13))];
  const isbnChecks: CatalogMatchDiagnostic["isbnChecks"] = [];
  const isbnMatches = new Map<string, CatalogRow & { raw_json: string }>();

  for (const isbn of identifiers) {
    const rows = await db.prepare(`
      SELECT source_item_id, title, author, isbn, raw_json
      FROM catalog_items
      WHERE library_id = ?
        AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(UPPER(isbn), '-', ''), ' ', ''), 'ISBN', ''), ':', ''), '.', '') = ?
      LIMIT 20
    `).bind(libraryId, isbn).all<CatalogRow & { raw_json: string }>();
    const matches = rows.results.map(row => ({
      id: row.source_item_id, title: row.title, author: row.author, isbn: row.isbn ?? null
    }));
    isbnChecks.push({ isbn, matchCount: matches.length, matches });
    for (const row of rows.results) isbnMatches.set(row.source_item_id, row);
  }

  if (isbnMatches.size === 1) {
    const row = [...isbnMatches.values()][0];
    return {
      status: "in_catalog",
      match: { id: row.source_item_id, title: row.title, author: row.author, catalogUrl: safeCatalogUrl(row.raw_json) },
      diagnostic: null
    };
  }
  if (isbnMatches.size > 1) {
    return {
      status: "unknown", match: null,
      diagnostic: {
        reason: "multiple_isbn_matches",
        message: "Die Google-ISBN(s) passen auf mehrere unterschiedliche Katalogeinträge.",
        isbnChecks, titleAuthorCheck: null
      }
    };
  }

  const title = info?.title?.trim();
  const authors = info?.authors ?? [];
  if (title && authors.length) {
    const titleAuthorMatches = new Map<string, CatalogRow & { raw_json: string }>();
    const normalizedTitle = normalizeCatalogTitle(title);
    // Search by a distinctive title token first; punctuation in catalog titles
    // must not prevent SQL LIKE from finding the candidate row.
    const titleNeedle = normalizedTitle.split(/\s+/)
      .filter(token => token.length >= 8)
      .sort((a, b) => b.length - a.length)[0] ?? "";
    const rows = titleNeedle
      ? await db.prepare(`
          SELECT source_item_id, title, author, isbn, raw_json
          FROM catalog_items
          WHERE library_id = ? AND title LIKE ?
          LIMIT 100
        `).bind(libraryId, `%${titleNeedle}%`).all<CatalogRow & { raw_json: string }>()
      : { results: [] as (CatalogRow & { raw_json: string })[] };
    for (const row of rows.results) {
      if (normalizeCatalogTitle(row.title) !== normalizedTitle || !row.author) continue;
      const catalogAuthorTokens = new Set(normalizeAuthor(row.author).split(/\\s+/));
      if (authors.slice(0, 3).some(author =>
        normalizeAuthor(author).split(/\\s+/).every(token => catalogAuthorTokens.has(token))
      )) {
        titleAuthorMatches.set(row.source_item_id, row);
      }
    }
    const matches = [...titleAuthorMatches.values()].map(row => ({
      id: row.source_item_id, title: row.title, author: row.author, isbn: row.isbn ?? null
    }));
    const titleAuthorCheck = { title, authors: authors.slice(0, 3), matchCount: matches.length, matches };

    if (titleAuthorMatches.size === 1) {
      const row = [...titleAuthorMatches.values()][0];
      return {
        status: "in_catalog",
        match: { id: row.source_item_id, title: row.title, author: row.author, catalogUrl: safeCatalogUrl(row.raw_json) },
        diagnostic: null
      };
    }
    if (titleAuthorMatches.size > 1) {
      return {
        status: "unknown", match: null,
        diagnostic: {
          reason: "multiple_title_author_matches",
          message: "Titel und Autor passen auf mehrere Katalogeinträge.",
          isbnChecks, titleAuthorCheck
        }
      };
    }
    return {
      status: identifiers.length ? "unknown" : "not_in_catalog",
      match: null,
      diagnostic: {
        reason: identifiers.length ? "isbn_and_title_author_no_match" : "title_author_no_match",
        message: identifiers.length
          ? "Keine der von Google gelieferten ISBNs und auch Titel + Autor ergeben keinen Katalogtreffer."
          : "Titel + Autor wurden im Katalog nicht exakt gefunden; Google liefert für diesen Vorschlag keine ISBN.",
        isbnChecks, titleAuthorCheck
      }
    };
  }

  return {
    status: "unknown", match: null,
    diagnostic: {
      reason: "insufficient_google_metadata",
      message: "Google Books liefert weder ausreichend ISBN-Daten noch Titel und Autor für einen zuverlässigen Abgleich.",
      isbnChecks, titleAuthorCheck: null
    }
  };
}

/**
 * Finds related books through public Google Books volume searches and annotates
 * each result with a match against this library's own catalog.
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
  let successfulRecommendationQueries = 0;
  let lastRecommendationError: unknown = null;
  for (const query of [...new Set(queries)]) {
    const url = new URL("https://www.googleapis.com/books/v1/volumes");
    url.searchParams.set("q", query);
    url.searchParams.set("key", apiKey);
    url.searchParams.set("maxResults", "10");
    url.searchParams.set("printType", "books");
    url.searchParams.set("orderBy", "relevance");
    url.searchParams.set("langRestrict", "de");
    try {
      const response = await googleGet<GoogleVolumesResponse>(url);
      successfulRecommendationQueries++;
      for (const volume of response.items ?? []) {
        if (volume.id && volume.id !== sourceVolume.id) candidates.set(volume.id, volume);
      }
    } catch (error) {
      lastRecommendationError = error;
      console.warn("Google Books recommendation query failed; continuing with remaining queries.", error);
      continue;
    }
    if (candidates.size >= 30) break;
  }
  if (successfulRecommendationQueries === 0 && lastRecommendationError) {
    throw lastRecommendationError;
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
      catalogMatch: catalog.match,
      catalogDiagnostic: catalog.diagnostic
    });
  }
  return suggestions;
}
