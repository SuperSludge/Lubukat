import test from "node:test";
import assert from "node:assert/strict";
import { recommend } from "./recommender.mjs";

const source = {
  id: "1",
  title: "Abenteuer in den Alpen",
  mediaType: "Buch",
  systematik: "JO (Sport)",
  subjects: ["Bergsteigen", "Alpen", "Natur"],
  interests: ["Outdoor"],
  description: "Eine Gruppe erlebt ein Abenteuer beim Bergsteigen in den Alpen.",
  author: "Anna Beispiel",
  contributors: [{ role: "Verfasser/-in", name: "Anna Beispiel" }]
};

test("prefers the same media type when content relevance is equal", () => {
  const sameType = { ...source, id: "2", title: "Abenteuer in den Alpen – Roman" };
  const otherType = { ...sameType, id: "3", mediaType: "Hörbuch" };
  const results = recommend(source, [source, otherType, sameType]);

  assert.equal(results[0].item.id, "2");
  assert.ok(results[0].reasons.some(reason => reason.type === "same_media_type"));
});

test("allows a highly relevant other media type to outrank a weak same-type match", () => {
  const weakBook = {
    id: "2",
    title: "Der Fall am Hafen",
    mediaType: "Buch",
    systematik: "KR (Kriminalromane)",
    subjects: ["Natur"],
    description: "Ein Ermittler untersucht einen rätselhaften Mord."
  };
  const strongAudiobook = {
    id: "3",
    title: "Bergabenteuer in den Alpen",
    mediaType: "Hörbuch",
    systematik: "JO (Sport)",
    subjects: ["Bergsteigen", "Alpen", "Natur"],
    interests: ["Outdoor"],
    description: "Eine Gruppe erlebt ein Abenteuer beim Bergsteigen in den Alpen."
  };
  const results = recommend(source, [source, weakBook, strongAudiobook]);

  assert.equal(results[0].item.id, "3");
  assert.ok(results[0].contentScore > results[1].contentScore);
});

test("renormalizes weights when metadata is missing", () => {
  const sparseSource = { id: "10", title: "Wandern in den Bergen", mediaType: "Buch", description: "Eine Reise durch die Berge und alpine Landschaft." };
  const sparseMatch = { id: "11", title: "Wandern in den Bergen", mediaType: "Buch", description: "Eine Reise durch die Berge und alpine Landschaft." };
  const results = recommend(sparseSource, [sparseSource, sparseMatch]);

  assert.equal(results.length, 1);
  assert.ok(results[0].contentScore > 0.9);
});

test("excludes the selected record and same-media ISBN duplicates", () => {
  const duplicate = { ...source, id: "2", isbn: "978-3-123456-78-9" };
  const sameWork = { ...source, id: "3", isbn: "978-3-123456-78-9" };
  const crossMedia = { ...source, id: "4", mediaType: "Hörbuch", isbn: "978-3-123456-78-9" };
  const results = recommend({ ...source, isbn: "978-3-123456-78-9" }, [source, duplicate, sameWork, crossMedia]);

  assert.deepEqual(results.map(result => result.item.id), ["4"]);
});

test("returns match reasons and component scores for inspection", () => {
  const match = { ...source, id: "2", title: "Abenteuer in den Alpen – Roman" };
  const [result] = recommend(source, [source, match]);

  assert.ok(result.components.subjects > 0);
  assert.equal(result.matchDetails.subjects.score, result.components.subjects);
  assert.ok(result.matchDetails.subjects.sharedValues.includes("bergsteigen"));
  assert.ok(result.matchDetails.title.sharedTermCount > 0);
  assert.ok(result.reasons.some(reason => reason.type === "shared_subject" && reason.value === "alpen"));
  assert.ok(result.reasons.some(reason => reason.type === "same_media_type"));
});

test("uses contributor objects from the catalog schema", () => {
  const match = {
    id: "12",
    title: "Ein anderes Thema",
    mediaType: "Buch",
    contributors: [{ role: "Illustrator/-in", name: "Anna Beispiel" }]
  };
  const [result] = recommend(source, [source, match]);
  assert.ok(result);
  assert.ok(result.reasons.some(reason => reason.type === "shared_contributor" && reason.value === "anna beispiel"));
});
