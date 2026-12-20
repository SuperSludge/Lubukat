import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { buildCorpusStats, recommend } from "./recommender.mjs";

const catalogPath = resolve(process.cwd(), "../../data/catalog.json");
const outputPath = resolve(process.cwd(), "../../data/recommendation-evaluation.json");
const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
const books = catalog.books ?? [];
if (!books.length) throw new Error("Catalog contains no books.");

const completeness = book =>
  Number(Boolean(book.subjects?.length)) +
  Number(Boolean(book.interests?.length)) +
  Number(Boolean(book.systematik)) +
  Number(Boolean(book.description)) * 2 +
  Number(Boolean(book.contributors?.length || book.author)) +
  Number(Boolean(book.title));

const groups = new Map();
for (const book of books) {
  const type = book.mediaType || "Unbekannt";
  if (!groups.has(type)) groups.set(type, []);
  groups.get(type).push(book);
}

const orderedGroups = [...groups.entries()]
  .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "de"));

const selected = [];
for (const [mediaType, records] of orderedGroups) {
  const best = [...records].sort((a, b) =>
    completeness(b) - completeness(a) || String(a.id).localeCompare(String(b.id), "de")
  )[0];
  if (best) selected.push({ ...best, _evaluationMediaType: mediaType });
}
let cursor = 0;
while (selected.length < Math.min(24, books.length)) {
  const [mediaType, records] = orderedGroups[cursor % orderedGroups.length];
  const already = new Set(selected.filter(x => x._evaluationMediaType === mediaType).map(x => x.id));
  const next = [...records]
    .filter(x => !already.has(x.id))
    .sort((a, b) => completeness(b) - completeness(a) || String(a.id).localeCompare(String(b.id), "de"))[0];
  if (next) selected.push({ ...next, _evaluationMediaType: mediaType });
  cursor++;
  if (cursor > books.length * 2) break;
}

const corpusStats = buildCorpusStats(books);
const evaluations = selected.map(seed => ({
  seed: {
    id: seed.id,
    title: seed.title,
    mediaType: seed.mediaType || "Unbekannt",
    subjects: seed.subjects ?? [],
    systematik: seed.systematik ?? null
  },
  recommendations: recommend(seed, books, { limit: 10, corpusStats }).map(result => ({
    id: result.item.id,
    title: result.item.title,
    mediaType: result.item.mediaType || "Unbekannt",
    contentScore: Number(result.contentScore.toFixed(4)),
    finalScore: Number(result.finalScore.toFixed(4)),
    reasons: result.reasons
  }))
}));

const report = {
  generatedAt: new Date().toISOString(),
  catalogExtractedAt: catalog.extractedAt,
  catalogRecords: books.length,
  mediaTypeCounts: Object.fromEntries(orderedGroups.map(([type, records]) => [type, records.length])),
  seedCount: evaluations.length,
  averageRecommendations: Number((evaluations.reduce((sum, item) => sum + item.recommendations.length, 0) / Math.max(evaluations.length, 1)).toFixed(2)),
  evaluations
};

await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify({
  output: "data/recommendation-evaluation.json",
  catalogRecords: report.catalogRecords,
  seedCount: report.seedCount,
  averageRecommendations: report.averageRecommendations,
  mediaTypeCounts: report.mediaTypeCounts,
  seeds: evaluations.map(item => ({
    id: item.seed.id,
    title: item.seed.title,
    mediaType: item.seed.mediaType,
    recommendationCount: item.recommendations.length,
    topRecommendations: item.recommendations.slice(0, 3)
  }))
}, null, 2));
