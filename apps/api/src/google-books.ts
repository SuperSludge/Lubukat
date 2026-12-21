export interface GoogleBooksSource {
  title: string;
  author: string | null;
  isbn: string | null;
}

export interface GoogleBooksSuggestion {
  id: string;
  title: string;
  authors: string[];
  description: string | null;
  publishedDate: string | null;
  thumbnail: string | null;
  infoLink: string | null;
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

function normalizeIsbn(value: string): string {
  return value.toUpperCase().replace(/[^0-9X]/g, "");
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("de");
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

/**
 * Finds related books through public Google Books volume searches and annotates
 * each result with all catalog titles by the same author.
 */
export async function getGoogleBooksRecommendations(
  db: D1Database,
  libraryId: string,
  source: GoogleBooksSource,
  apiKey: string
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

    suggestions.push({
      id: volume.id,
      title: info.title,
      authors: info.authors ?? [],
      description: info.description ?? null,
      publishedDate: info.publishedDate ?? null,
      thumbnail: info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail ?? null,
      infoLink: info.infoLink ?? null
    });
  }
  return suggestions;
}
