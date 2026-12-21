interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
}
interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

declare module "*.mjs" {
  export function buildCorpusStats(records: any[]): any;
  export function recommend(source: any, catalog: any[], options?: any): any[];
}
