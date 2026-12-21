# Lubukat recommendation engine

## Product rule

Recommendations are primarily drawn from the same media type as the selected item. Suitable items from other media types may be added as complementary discoveries.

Media type is a ranking preference, not a substitute for content relevance. A highly relevant audiobook may outrank a weakly related book. The engine must not fill a list with irrelevant items just to reach ten results.

## First implementation: content-based ranking

The first version uses only the public catalog snapshot. It does not require user profiles, borrowing histories, external book services, or an embedding API.

For a selected catalog item, the engine:

1. Excludes the selected record itself and same-media records with the same ISBN. More advanced edition/work deduplication is not implemented yet.
2. Computes content similarity against the remaining catalog.
3. Applies a modest same-media-type preference.
4. Selects up to ten results, preferring same-type candidates first but admitting cross-media candidates when they are genuinely relevant.
5. Returns an explanation of the strongest matching signals for each result.

### Signals

| Signal | Initial role |
| --- | --- |
| Description / Inhaltstext | Main content signal when present |
| Subjects / Schlagwörter | Strong topical signal |
| Interests / Interessenskreise | Strong audience/topic signal |
| Systematics | Strong classification signal; compare hierarchy where possible |
| Title and subtitle | Supporting topic signal |
| Authors and contributors | Supporting signal; role-aware |
| Media type | Small ranking preference, never a relevance signal |
| Language | Future compatibility filter; not part of the current prototype |

Publisher, publication year, list price, rating, and Antolin data are not primary similarity signals. They may later support filters or audience-specific ranking, but should not make unrelated titles appear similar.

## Initial scoring model

Keep the score components separate and configurable. A first candidate model is:

- 35% subject similarity
- 25% systematics similarity
- 15% description similarity
- 15% title similarity
- 5% interests similarity
- 5% contributor similarity

These are starting weights for evaluation, not final truth. If a field is missing on either item, redistribute its weight proportionally across the available signals rather than treating missing metadata as a mismatch.

For keyword-like fields, use normalized tokens and inverse-document-frequency weighting so that rare, informative terms count more than common terms. For multi-value fields, use weighted Jaccard similarity. For descriptions and titles, use token-based TF-IDF cosine similarity in the first version. Systematics are tokenized in the baseline; explicit parent/child code relationships can be added after inspecting the full set of actual values.

The current prototype adds a same-media-type bonus of 0.06 after content similarity and uses a provisional minimum content score of 0.04. These are experimental defaults, not tuned values. Keep the bonus small enough that a strong cross-media match can beat a weak same-media match. Do not assign a media-type bonus to unknown media types.

The engine should expose both the content score and the final ranking score. This makes ranking decisions inspectable and tunable.

## Building the recommendation list

Use adaptive selection, not a rigid 7/2/1 split:

- First rank relevant candidates of the same media type.
- Then consider other media types and include the strongest relevant matches.
- Exclude same-media ISBN duplicates; broader work/edition deduplication remains a later improvement.
- Return fewer than ten results if the catalog does not contain ten candidates above the minimum relevance threshold.

This gives same-type recommendations priority without hiding a genuinely useful audiobook, film, Tonie, magazine, game, or other catalog medium.

## Explanations

Each result should carry machine-readable match reasons, for example:

- shared_subject: "Bergsteigen"
- shared_interest: "Natur"
- related_systematic: "Outdoor / Sport"
- similar_description: true
- same_media_type: true

The UI can turn these into short, human-readable explanations. Never claim a match reason that was not actually used in the score.

## Evaluation before tuning

Create a small, deliberately varied evaluation set of approximately 20–30 seed items covering different media types, age groups, fiction/non-fiction, and sparse/rich metadata.

For each seed:

1. Generate the top ten recommendations.
2. Have a human judge relevance (e.g. relevant / partly relevant / not relevant).
3. Record obvious false positives, duplicates, and useful cross-media discoveries.
4. Compare ranking changes when weights or media preference change.

Track at least precision among the top ten, the proportion of seeds with useful recommendations, duplicate rate, and the number/quality of cross-media recommendations. Do not tune only against a handful of familiar titles.

## Later enhancement: semantic embeddings

After the metadata-based baseline has been measured, evaluate embeddings for descriptions and Inhaltstext. Embeddings can identify conceptual matches even when the catalog uses different words.

Keep embeddings optional and separate from the baseline:
- no external embedding API is required for version one;
- compare embedding results against the same human-rated evaluation set;
- combine semantic similarity with metadata signals only if it measurably improves relevance;
- record model/version and regenerate vectors when the model changes.

## Data quality dependencies

The first complete snapshot provides useful initial coverage figures: 5,505 records have subjects, 745 have interests, and raw detail fields include 1,024 Inhaltstext values plus 29 Zusammenfassung des Inhalts values. The previous snapshot's normalized description count was zero, so the extractor mapping must be verified in the next full import before relying on descriptions.
- inspect the remaining unclassified media records;
- verify the consistency of subjects, interests, and systematics;
- preserve original LITTERAre fields so future ranking improvements do not require scraping again.

Availability is independent of recommendation relevance and must not be baked into the similarity score. It can later be shown as current catalogue status or used as a separate display/filter preference.

## Version-one boundary

Version one is a deterministic, explainable, content-based recommender over the library's catalog. Collaborative filtering and personal borrowing-history recommendations are explicitly out of scope until suitable, privacy-reviewed data exists.
