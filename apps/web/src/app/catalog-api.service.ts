import { Injectable } from '@angular/core';
import { environment } from '../environments/environment';

export interface CatalogItem {
  id: string;
  title: string;
  mediaType?: string | null;
  author?: string | null;
  isbn?: string | null;
  cover?: string | null;
  description?: string | null;
  catalogUrl?: string | null;
}
export interface RecommendationMatchDetail {
  score: number;
  sharedValues: string[];
  sharedTerms: string[];
  sharedTermCount: number;
}
export interface Recommendation {
  item: CatalogItem;
  contentScore: number;
  finalScore: number;
  reasons: { type: string; value?: string }[];
  match: {
    components: Record<string, number>;
    details: Record<string, RecommendationMatchDetail>;
    sameMediaType: boolean;
  };
}
export interface RecommendationResult {
  source: CatalogItem;
  recommendations: Recommendation[];
}
export interface GoogleBooksSuggestion {
  id: string;
  title: string;
  authors: string[];
  description: string | null;
  publishedDate: string | null;
  thumbnail: string | null;
  infoLink: string | null;
  availability: 'in_catalog' | 'not_in_catalog' | 'unknown';
  catalogMatch: { id: string; title: string; author: string | null; catalogUrl: string | null } | null;
  catalogDiagnostic: {
    reason: string;
    message: string;
    isbnChecks: { isbn: string; matchCount: number; matches: { id: string; title: string; author: string | null; isbn: string | null }[] }[];
    titleAuthorCheck: { title: string; authors: string[]; matchCount: number; matches: { id: string; title: string; author: string | null; isbn: string | null }[] } | null;
  } | null;
}
export interface GoogleBooksResult {
  configured: boolean;
  recommendations: GoogleBooksSuggestion[];
}
interface SearchResult { items: CatalogItem[]; }
interface ApiError { error?: string; }

@Injectable({ providedIn: 'root' })
export class CatalogApiService {
  private readonly apiUrl = environment.apiUrl;
  private readonly libraryId = environment.libraryId;

  async search(query: string): Promise<CatalogItem[]> {
    const url = new URL('/api/catalog/search', this.apiUrl);
    url.searchParams.set('library', this.libraryId);
    url.searchParams.set('q', query);
    const response = await fetch(url);
    const data = await response.json() as SearchResult & ApiError;
    if (!response.ok) throw new Error(data.error || 'Die Suche ist fehlgeschlagen.');
    return data.items;
  }

  async recommendations(itemId: string): Promise<RecommendationResult> {
    const url = new URL('/api/recommendations', this.apiUrl);
    url.searchParams.set('library', this.libraryId);
    url.searchParams.set('itemId', itemId);
    const response = await fetch(url);
    const data = await response.json() as RecommendationResult & ApiError;
    if (!response.ok) throw new Error(data.error || 'Empfehlungen konnten nicht geladen werden.');
    return data;
  }

  async googleBooksRecommendations(itemId: string): Promise<GoogleBooksResult> {
    const url = new URL('/api/google-books/recommendations', this.apiUrl);
    url.searchParams.set('library', this.libraryId);
    url.searchParams.set('itemId', itemId);
    const response = await fetch(url);
    const data = await response.json() as GoogleBooksResult & ApiError;
    if (!response.ok) throw new Error(data.error || 'Google-Books-Vorschläge konnten nicht geladen werden.');
    return data;
  }
}
