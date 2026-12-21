const DEFAULT_WEIGHTS = Object.freeze({
  subjects: 0.35,
  systematics: 0.25,
  description: 0.15,
  title: 0.15,
  interests: 0.05,
  contributors: 0.05
});

const STOP_WORDS = new Set((
  "aber als am an auch auf aus bei bin bis bist da dadurch daher darum das dass dein deine dem den der des die dies diese dieser dieses doch dort du durch ein eine einem einen einer eines er für gegen gewesen hat hatte haben hier hin hinter ich im in ist ja jede jedem jeden jeder jedes kann kein keine mit muss nach nicht nichts noch nun oder ohne sehr sein seine sich sie sind so über um und uns unser unter vom von vor war waren warst was weg weil weiter welche welchem welchen welcher welches wenn werde werden wie wieder wir wo zu zum zur"
).split(/\s+/));

function normalize(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("de")
    .replace(/[’']/g, "")
    .replace(/ß/g, "ss")
    .trim();
}

function tokens(value) {
  return normalize(value)
    .match(/[\p{L}\p{N}]+/gu)
    ?.filter(token => token.length > 1 && !STOP_WORDS.has(token)) ?? [];
}

function values(record, field) {
  const aliases = { systematics: "systematik" };
  const value = record?.[field] ?? record?.[aliases[field]];
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  return value == null || value === "" ? [] : [String(value)];
}

function contributorNames(record) {
  const contributors = Array.isArray(record?.contributors) ? record.contributors : [];
  const names = contributors
    .map(item => typeof item === "string" ? item : item?.name)
    .filter(Boolean);
  if (record?.author) names.push(String(record.author));
  return [...new Set(names.map(normalize).filter(Boolean))];
}

function documentTerms(record, field) {
  const source = field === "contributors"
    ? contributorNames(record)
    : values(record, field);
  return new Set(source.flatMap(tokens));
}

export function buildCorpusStats(records) {
  const fields = ["subjects", "systematics", "description", "title", "interests", "contributors"];
  const idf = Object.fromEntries(fields.map(field => [field, new Map()]));
  for (const field of fields) {
    const documentFrequency = new Map();
    for (const record of records) {
      for (const term of documentTerms(record, field)) {
        documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
      }
    }
    for (const [term, count] of documentFrequency) {
      idf[field].set(term, Math.log(1 + (records.length + 1) / (count + 1)) + 1);
    }
  }
  return { documentCount: records.length, idf };
}

function weightedJaccard(left, right, weights) {
  if (!left.size || !right.size) return null;
  const terms = new Set([...left, ...right]);
  let intersection = 0;
  let union = 0;
  for (const term of terms) {
    const weight = weights?.get(term) ?? 1;
    if (left.has(term) && right.has(term)) intersection += weight;
    union += weight;
  }
  return union ? intersection / union : 0;
}

function tfidfCosine(leftText, rightText, weights) {
  const leftTokens = tokens(leftText);
  const rightTokens = tokens(rightText);
  if (!leftTokens.length || !rightTokens.length) return null;
  const vector = source => {
    const counts = new Map();
    for (const term of source) counts.set(term, (counts.get(term) ?? 0) + 1);
    const result = new Map();
    for (const [term, count] of counts) {
      const idf = weights?.get(term) ?? 1;
      result.set(term, (1 + Math.log(count)) * idf);
    }
    return result;
  };
  const a = vector(leftTokens);
  const b = vector(rightTokens);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const value of a.values()) normA += value * value;
  for (const value of b.values()) normB += value * value;
  for (const [term, value] of a) dot += value * (b.get(term) ?? 0);
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

function featureScore(left, right, field, stats) {
  if (field === "title" || field === "description") {
    const a = values(left, field).join(" ");
    const b = values(right, field).join(" ");
    return a && b ? tfidfCosine(a, b, stats.idf[field]) : null;
  }
  const a = documentTerms(left, field);
  const b = documentTerms(right, field);
  return a.size && b.size ? weightedJaccard(a, b, stats.idf[field]) : null;
}

function sharedValues(left, right, field) {
  const leftValues = field === "contributors" ? contributorNames(left) : values(left, field).map(normalize);
  const rightValues = new Set(field === "contributors" ? contributorNames(right) : values(right, field).map(normalize));
  return leftValues.filter(value => rightValues.has(value));
}

function matchDetails(left, right, components) {
  return Object.fromEntries(Object.entries(components).map(([field, score]) => {
    const leftTerms = documentTerms(left, field);
    const rightTerms = documentTerms(right, field);
    const commonTerms = [...leftTerms].filter(term => rightTerms.has(term)).sort();
    const commonValues = field === "title" || field === "description" ? [] : sharedValues(left, right, field);
    return [field, {
      score,
      sharedValues: commonValues,
      sharedTerms: commonTerms.slice(0, 12),
      sharedTermCount: commonTerms.length
    }];
  }));
}

function duplicateInSameMediaType(source, candidate) {
  if (!source.mediaType || source.mediaType !== candidate.mediaType) return false;
  const sourceIsbn = normalize(source.isbn);
  const candidateIsbn = normalize(candidate.isbn);
  return Boolean(sourceIsbn && candidateIsbn && sourceIsbn === candidateIsbn);
}

/**
 * Content-based recommendations for a single catalog item.
 *
 * The corpus is kept in memory for the first offline prototype. A caller may
 * precompute and pass corpusStats when generating multiple recommendation lists.
 */
export function recommend(source, catalog, options = {}) {
  const {
    limit = 10,
    minContentScore = 0.04,
    mediaTypeBonus = 0.06,
    weights = DEFAULT_WEIGHTS,
    corpusStats = buildCorpusStats(catalog)
  } = options;

  const ranked = [];
  for (const candidate of catalog) {
    if (!candidate || candidate.id === source.id || duplicateInSameMediaType(source, candidate)) continue;

    const components = {};
    let weightedTotal = 0;
    let availableWeight = 0;
    for (const [field, weight] of Object.entries(weights)) {
      const score = featureScore(source, candidate, field, corpusStats);
      if (score === null) continue;
      components[field] = score;
      weightedTotal += score * weight;
      availableWeight += weight;
    }
    if (!availableWeight) continue;

    const contentScore = weightedTotal / availableWeight;
    if (contentScore < minContentScore) continue;
    const sameMediaType = Boolean(source.mediaType && candidate.mediaType && source.mediaType === candidate.mediaType);
    const finalScore = contentScore + (sameMediaType ? mediaTypeBonus : 0);

    const reasons = [];
    for (const value of sharedValues(source, candidate, "subjects")) reasons.push({ type: "shared_subject", value });
    for (const value of sharedValues(source, candidate, "interests")) reasons.push({ type: "shared_interest", value });
    for (const value of sharedValues(source, candidate, "contributors")) reasons.push({ type: "shared_contributor", value });
    if ((components.systematics ?? 0) >= 0.25) reasons.push({ type: "related_systematics" });
    if ((components.description ?? 0) >= 0.2) reasons.push({ type: "similar_description" });
    if (sameMediaType) reasons.push({ type: "same_media_type" });

    ranked.push({ item: candidate, contentScore, finalScore, components, sameMediaType, reasons });
  }

  return ranked
    .sort((a, b) => b.finalScore - a.finalScore || b.contentScore - a.contentScore || String(a.item.title).localeCompare(String(b.item.title), "de"))
    .slice(0, Math.max(0, limit))
    .map(result => ({ ...result, matchDetails: matchDetails(source, result.item, result.components) }));
}

export { DEFAULT_WEIGHTS };
