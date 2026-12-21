# Lubukat recommender prototype

A dependency-free, deterministic content-based recommender. It consumes records from `data/catalog.json` and is intentionally separate from the LITTERAre extractor.

## Run tests

```bash
npm test
```

## Use from Node.js

```js
import { buildCorpusStats, recommend } from "./src/recommender.mjs";

const corpusStats = buildCorpusStats(catalog.books);
const results = recommend(selectedBook, catalog.books, { corpusStats, limit: 10 });
```

The recommender expects the current catalog field names:

- `id`, `title`, `mediaType`, `systematik`
- `subjects[]`, `interests[]`
- `description`, `author`, `contributors[]`
- `isbn`

Each result contains the catalog item, content score, final score, individual feature scores, and machine-readable match reasons.

## Current limitations

- This is a ranking prototype, not yet integrated into the Angular application or Cloudflare API.
- Initial weights and the same-media bonus are experimental.
- Systematics currently use token similarity; explicit parent/child classification relationships are not yet modeled.
- The prototype ranks one selected item against an in-memory catalog. Production indexing and precomputation are later tasks.
- Recommendation quality still needs evaluation against the refreshed full catalog and human relevance judgements.
