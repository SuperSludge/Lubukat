declare module "../../../tools/recommender/src/recommender.mjs" {
  export function buildCorpusStats(records: any[]): any;
  export function recommend(source: any, catalog: any[], options?: any): any[];
}
