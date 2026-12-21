import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as cheerio from "cheerio";

const BASE = "https://ludesch.litkatalog.eu";
const SEARCH = new URL("/litterare/simple_search", BASE).toString();
const UA = "LubukatCatalogResearch/0.1 (public catalog sample)";

type BookLink = { id: string; url: string; title: string };
type CatalogField = { label: string; value: string };
type CatalogContributor = { role: string; name: string };

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const absolute = (href: string) => new URL(href, BASE).toString();

async function getHtml(url: string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    headers: { "user-agent": UA, accept: "text/html", ...init?.headers },
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}: ${url}`);
  return { html: await response.text(), url: response.url };
}

function findSearchForm($: cheerio.CheerioAPI) {
  const formElement = $("form").toArray().find(form => $(form).find('[name="query"]').length > 0);
  if (!formElement) throw new Error('Search form with field "query" was not found.');
  const form = $(formElement);
  const fields = new URLSearchParams();
  form.find('input[type="hidden"][name], select[name]').each((_, el) => {
    const item = $(el);
    const name = item.attr("name");
    if (!name) return;
    const value = el.tagName.toLowerCase() === "select"
      ? item.find("option:selected").attr("value") ?? item.find("option").first().attr("value") ?? ""
      : item.attr("value") ?? "";
    fields.set(name, value);
  });
  fields.set("query", "");
  return {
    action: absolute(form.attr("action") || "/litterare/simple_search"),
    method: (form.attr("method") || "get").toLowerCase(),
    fields
  };
}

async function searchBooks(query: string, limit: number) {
  const initial = await getHtml(SEARCH);
  const form = findSearchForm(cheerio.load(initial.html));
  form.fields.set("query", query);
  let result;
  if (form.method === "post") {
    result = await getHtml(form.action, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.fields.toString()
    });
  } else {
    const url = new URL(form.action);
    for (const [key, value] of form.fields) url.searchParams.set(key, value);
    result = await getHtml(url.toString());
  }

  const $ = cheerio.load(result.html);
  const text = clean($("body").text());
  const count = text.match(/Ergebnisse\s+\d+\s*-\s*\d+\s+von\s+[\d.]+/)?.[0] ?? null;
  const seen = new Set<string>();
  const books: BookLink[] = [];
  $('a[href*="/litterare/manDetail/"]').each((_, el) => {
    if (books.length >= limit) return;
    const href = $(el).attr("href") ?? "";
    const id = href.match(/\/litterare\/manDetail\/(\d+)/)?.[1];
    const title = clean($(el).text());
    if (!id || !title || seen.has(id)) return;
    seen.add(id);
    books.push({ id, url: absolute(href), title });
  });
  return { books, count, url: result.url };
}

/**
 * LITTERAre stores bibliographic metadata in Bootstrap rows. The label is
 * normally a .lre_name_column and its value is a sibling column in the same row.
 * Some rows (e.g. the compact title) are headings and intentionally have no value.
 */
function detailFields($: cheerio.CheerioAPI): CatalogField[] {
  const fields: CatalogField[] = [];
  const add = (labelText: string, valueText: string) => {
    const label = clean(labelText).replace(/:$/, "");
    const value = clean(valueText);
    if (!label || !value || label === value) return;
    fields.push({ label, value });
  };

  // Standard bibliographic rows: label in .lre_name_column, value in .lre_value.
  $(".lre_name_column").each((_, labelElement) => {
    const labelColumn = $(labelElement);
    const row = labelColumn.closest(".row");
    if (!row.length) return;
    const label = clean(labelColumn.text());
    if (!label) return;

    // The value column is explicitly marked .lre_value. Its class often starts
    // with "lre_value", not "col", so selecting by Bootstrap prefix loses it.
    const valueColumn = row.children(".lre_value").first();
    if (valueColumn.length) add(label, valueColumn.text());
  });

  // Linked entities (authors, illustrators, publishers, etc.) use a different
  // structure: .lre_name_value_name + .lre_value inside a .row.lre_name_value.
  $(".row.lre_name_value").each((_, rowElement) => {
    const row = $(rowElement);
    const label = row.children(".lre_name_value_name").first();
    const value = row.children(".lre_value").first();
    if (label.length && value.length) add(label.text(), value.text());
  });

  return [...new Map(fields.map(field => [
    `${field.label.toLocaleLowerCase("de")}|${field.value}`, field
  ])).values()];
}

function firstField(fields: CatalogField[], ...labels: string[]) {
  const wanted = labels.map(label => label.toLocaleLowerCase("de"));
  return fields.find(field => wanted.includes(field.label.toLocaleLowerCase("de")) && field.value)?.value ?? null;
}

function allFields(fields: CatalogField[], ...labels: string[]) {
  const wanted = labels.map(label => label.toLocaleLowerCase("de"));
  return fields
    .filter(field => wanted.includes(field.label.toLocaleLowerCase("de")) && field.value)
    .map(field => field.value);
}

function contributorsFrom(fields: CatalogField[]): CatalogContributor[] {
  const roles = [
    "Verfasser/-in",
    "Geistige/-r Schöpfer/-in",
    "Illustrator/-in",
    "Übersetzer/-in",
    "Herausgeber/-in",
    "Herausgebendes Organ",
    "Künstler/-in",
    "Mitwirkende/-r",
    "Erzähler/-in",
    "Komponist/-in",
    "Schauspieler/-in",
    "Regisseur/-in",
    "Redner/-in",
    "Fotograf/-in",
    "Verfasser/-in von ergänzendem Text",
    "Sonstige"
  ];
  return roles.flatMap(role => allFields(fields, role).map(name => ({ role, name })));
}

function classifyMedia(
  resource: string | null,
  systematik: string | null,
  carrierType: string | null,
  contentType: string | null,
  catalogMediaType: string | null
) {
  const classify = (raw: string | null) => {
    const value = (raw ?? "").toLocaleLowerCase("de");
    if (!value) return null;
    if (/\btonie\b/.test(value)) return "Tonie";
    if (/hörbuch|hoerbuch|\bhb\b|gesprochenes wort/.test(value)) return "Hörbuch";
    if (/e-book|ebook|online-ressource/.test(value)) return "E-Book";
    if (/zeitschrift|magazin|\bzs\b/.test(value)) return "Zeitschrift";
    if (/\bdvd\b|blu.?ray|film|videodisk/.test(value)) return "Film";
    if (/\bcd\b|tonträger|musik|audiodisk/.test(value)) return "Audio";
    if (/software|computerdisk|cd-rom/.test(value)) return "Software";
    if (/^gegenstand$/.test(value)) return "Gegenstand";
    if (/^sonstige$/.test(value)) return "Sonstiges";
    if (/\bkarte\b|kartograf|landkarte/.test(value)) return "Karte";
    if (/\bbuch\b|\b(j|k|jd)\b|kinderbuch/.test(value)) return "Buch";
    if (/\bspiel(e)?\b/.test(value)) return "Spiel";
    return null;
  };
  return classify(resource) ?? classify(catalogMediaType) ??
    classify(carrierType) ?? classify(contentType) ?? classify(systematik);
}
function readCover($: cheerio.CheerioAPI) {
  const candidates = $('img[alt="Titelbild"][src]').toArray()
    .map(el => $(el).attr("src") ?? "")
    .filter(src => src && !/NO_IMAGE/i.test(src) && /\/image\//i.test(src));
  return candidates.length ? absolute(candidates[0]) : null;
}

async function readDetail(book: BookLink) {
  const response = await getHtml(book.url);
  const $ = cheerio.load(response.html);
  const fields = detailFields($);
  const systematik = firstField(fields, "Systematik");
  const resource = firstField(fields, "Ressource");
  const isbn = firstField(fields, "ISBN13", "ISBN") ??
    clean($("body").text()).match(/ISBN(?:13)?\s*([0-9Xx-]{10,17})/)?.[1] ?? null;
  const title = clean($("h1.page-title").first().text()) || book.title;
  const contributors = contributorsFrom(fields);
  const author = firstField(fields, "Autor", "Autoren", "Verfasser", "Verfasserin", "Verfasser/-in", "Mitwirkende", "Geistiger Schöpfer", "Geistige/-r Schöpfer/-in", "Urheber");
  const description = firstField(fields, "Zusammenfassung des Inhalts", "Inhalt", "Zusammenfassung", "Beschreibung", "Abstract", "Annotation", "Kurzbeschreibung");

  return {
    id: book.id,
    url: response.url,
    title,
    catalogTitle: firstField(fields, "Titel"),
    mediaType: classifyMedia(
            resource,
            systematik,
            firstField(fields, "Datenträgertyp"),
            firstField(fields, "Inhaltstyp"),
            firstField(fields, "Medientyp")
          ),
    resource,
    systematik,
    author,
    contributors,
    subjects: allFields(fields, "Schlagwörter"),
    interests: allFields(fields, "Interessenskreise"),
    isbn,
    isbn10: firstField(fields, "ISBN10"),
    publisher: firstField(fields, "Verlag", "Verlagsname"),
    publicationDate: firstField(fields, "Erscheinungsdatum"),
    publicationPlace: firstField(fields, "Erscheinungsort"),
    language: firstField(fields, "Sprache der Expression"),
    extent: firstField(fields, "Umfang"),
    edition: firstField(fields, "Ausgabebezeichnung"),
    carrierType: firstField(fields, "Datenträgertyp"),
    contentType: firstField(fields, "Inhaltstyp"),
    listPrice: firstField(fields, "Listenpreis"),
    rating: firstField(fields, "Bewertung"),
    antolin: firstField(fields, "Antolin"),
    description,
    fields,
    cover: readCover($),
    // Availability belongs to individual copies. It is deliberately not
    // inferred from arbitrary page text; copy-row parsing is a separate step.
    holdings: [],
    availability: null
  };
}

async function inspectDetail(id: string) {
  const url = absolute(`/litterare/manDetail/${id}`);
  const page = await getHtml(url);
  const $ = cheerio.load(page.html);
  const labels = $(".lre_name_column").toArray().map((el) => {
    const label = $(el);
    const row = label.closest(".row");
    return {
      label: clean(label.text()),
      labelClass: label.attr("class") ?? "",
      parentTag: label.parent().prop("tagName")?.toString() ?? "",
      parentClass: label.parent().attr("class") ?? "",
      rowClass: row.attr("class") ?? "",
      rowChildren: row.children().toArray().map(child => ({
        tag: $(child).prop("tagName")?.toString() ?? "",
        className: $(child).attr("class") ?? "",
        text: clean($(child).text()).slice(0, 240)
      }))
    };
  });
  const namedValues = $(".lre_name_value, .lre_name_value_name").toArray().map(el => ({
    className: $(el).attr("class") ?? "",
    text: clean($(el).text()).slice(0, 240)
  }));
  const semantic = $("dt, dd, th, td, h1, h2, h3, h4").toArray().map(el => ({
    tag: $(el).prop("tagName")?.toString() ?? "",
    className: $(el).attr("class") ?? "",
    text: clean($(el).text()).slice(0, 160)
  })).filter(item => item.text);
  console.log(JSON.stringify({
    id,
    url: page.url,
    title: clean($("h1.page-title").first().text()),
    htmlLength: page.html.length,
    selectorCounts: {
      lreNameColumn: $(".lre_name_column").length,
      lreNameValue: $(".lre_name_value").length,
      lreNameValueName: $(".lre_name_value_name").length,
      rows: $(".row").length,
      tables: $("table").length,
      dt: $("dt").length,
      dd: $("dd").length,
      th: $("th").length,
      td: $("td").length
    },
    labels,
    namedValues,
    semantic
  }, null, 2));
}

async function inspect() {
  const page = await getHtml(SEARCH);
  const $ = cheerio.load(page.html);
  const form = findSearchForm($);
  const report = {
    url: page.url,
    title: $("title").first().text().trim(),
    searchForm: { action: form.action, method: form.method, fieldNames: [...form.fields.keys()] },
    resultCount: clean($("body").text()).match(/Ergebnisse\s+\d+\s*-\s*\d+\s+von\s+[\d.]+/)?.[0] ?? null,
    detailLinks: $('a[href*="/litterare/manDetail/"]').length,
    paginationLinks: $('a[href*="page="]').map((_, el) => ({ text: clean($(el).text()), href: $(el).attr("href") })).get(),
    htmlLength: page.html.length
  };
  console.log(JSON.stringify(report, null, 2));
}

function countBy<T>(items: T[], keySelector: (item: T) => string) {
  return items.reduce<Record<string, number>>((counts, item) => {
    const key = keySelector(item);
    counts[key] = (counts[key] ?? 0) + 1;
    return counts;
  }, {});
}

async function sample(query: string, limit: number) {
  const result = await searchBooks(query, limit);
  const books = [];
  for (const book of result.books) {
    books.push(await readDetail(book));
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  console.log(JSON.stringify({
    query,
    resultCount: result.count,
    extracted: books.length,
    mediaTypes: countBy(books, book => book.mediaType ?? "Unbekannt"),
    records: books.map(book => ({
      id: book.id,
      mediaType: book.mediaType,
      resource: book.resource,
      catalogMediaType: firstField(book.fields, "Medientyp"),
      carrierType: book.carrierType,
      contentType: book.contentType,
      hasIsbn: Boolean(book.isbn),
      hasPublisher: Boolean(book.publisher),
      hasCover: Boolean(book.cover),
      hasAuthor: Boolean(book.author),
      hasDescription: Boolean(book.description),
      hasSystematik: Boolean(book.systematik),
      fieldCount: book.fields.length,
      fieldLabels: [...new Set(book.fields.map(field => field.label))]
    }))
  }, null, 2));
}


async function catalogSample(pageIndexes: number[], limitPerPage: number) {
  const seen = new Set<string>();
  const links: BookLink[] = [];
  const pageReports: Array<{ page: number; found: number }> = [];

  for (const pageIndex of pageIndexes) {
    const url = new URL(SEARCH);
    url.searchParams.set("page", String(pageIndex));
    const page = await getHtml(url.toString());
    const $ = cheerio.load(page.html);
    let found = 0;
    $('a[href*="/litterare/manDetail/"]').each((_, el) => {
      if (found >= limitPerPage) return;
      const href = $(el).attr("href") ?? "";
      const id = href.match(/\/litterare\/manDetail\/(\d+)/)?.[1];
      const title = clean($(el).text());
      if (!id || !title || seen.has(id)) return;
      seen.add(id);
      found++;
      links.push({ id, url: absolute(href), title });
    });
    pageReports.push({ page: pageIndex, found });
    await new Promise(resolve => setTimeout(resolve, 350));
  }

  const books = [];
  for (const book of links) {
    books.push(await readDetail(book));
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  console.log(JSON.stringify({
    mode: "unfiltered-catalog-sample",
    pages: pageReports,
    extracted: books.length,
    mediaTypes: countBy(books, book => book.mediaType ?? "Unbekannt"),
    records: books.map(book => ({
      id: book.id,
      mediaType: book.mediaType,
      resource: book.resource,
      systematik: book.systematik,
      carrierType: book.carrierType,
      contentType: book.contentType,
      hasIsbn: Boolean(book.isbn),
      hasPublisher: Boolean(book.publisher),
      hasCover: Boolean(book.cover),
      hasAuthor: Boolean(book.author),
      hasDescription: Boolean(book.description),
      hasSystematik: Boolean(book.systematik),
      fieldCount: book.fields.length,
      fieldLabels: [...new Set(book.fields.map(field => field.label))]
    }))
  }, null, 2));
}


async function getHtmlWithRetry(url: string, attempts = 4) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await getHtml(url);
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const retryable = /HTTP (429|500|502|503|504)|fetch failed|timeout|ECONNRESET|UND_ERR/i.test(message);
      if (!retryable || attempt === attempts) break;
      const retryAfter = message.match(/retry.after[=: ]+(\d+)/i)?.[1];
      const waitMs = retryAfter ? Number(retryAfter) * 1000 : Math.min(30_000, 1_000 * 2 ** (attempt - 1));
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function catalogFull() {
  const maxPages = Number(process.env.MAX_PAGES ?? "0");
  if (!Number.isInteger(maxPages) || maxPages < 0 || maxPages > 505) {
    throw new Error("MAX_PAGES must be an integer between 0 and 505 (0 = complete catalog).");
  }
  const pageCount = maxPages === 0 ? 505 : maxPages;
  const limitedRun = maxPages > 0;
  const pageDelayMs = 200;
  const detailDelayMs = 250;
  const concurrency = 4;
  const linksById = new Map<string, BookLink>();
  const listingStartedAt = Date.now();
  let advertisedCount: string | null = null;

  console.log(JSON.stringify({ phase: "listing-pages", pageCount, limitedRun, pageDelayMs }));
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    const url = new URL(SEARCH);
    url.searchParams.set("page", String(pageIndex));
    const page = await getHtmlWithRetry(url.toString());
    const $ = cheerio.load(page.html);
    if (pageIndex === 0) {
      advertisedCount = clean($("body").text()).match(/Ergebnisse\s+\d+\s*-\s*\d+\s+von\s+[\d.]+/)?.[0] ?? null;
    }
    $('a[href*="/litterare/manDetail/"]').each((_, el) => {
      const href = $(el).attr("href") ?? "";
      const id = href.match(/\/litterare\/manDetail\/(\d+)/)?.[1];
      const title = clean($(el).text());
      if (id && title && !linksById.has(id)) linksById.set(id, { id, url: absolute(href), title });
    });
    if ((pageIndex + 1) % 25 === 0 || pageIndex === pageCount - 1) {
      const elapsedSeconds = Math.round((Date.now() - listingStartedAt) / 1000);
      const pagesPerSecond = (pageIndex + 1) / Math.max(elapsedSeconds, 1);
      const remainingPages = pageCount - pageIndex - 1;
      console.log(JSON.stringify({
        phase: "listing-progress",
        pagesFetched: pageIndex + 1,
        totalPages: pageCount,
        percent: Number(((pageIndex + 1) / pageCount * 100).toFixed(1)),
        uniqueRecords: linksById.size,
        elapsedSeconds,
        estimatedRemainingSeconds: Math.round(remainingPages / Math.max(pagesPerSecond, 0.001))
      }));
    }
    if (pageIndex + 1 < pageCount) await new Promise(resolve => setTimeout(resolve, pageDelayMs));
  }

  const links = [...linksById.values()];
  if (!limitedRun && links.length < 7000) {
    throw new Error(`Only ${links.length} unique catalog records found across ${pageCount} pages; refusing to write an incomplete snapshot.`);
  }

  console.log(JSON.stringify({ phase: "detail-pages", total: links.length, concurrency, detailDelayMs }));
  const records: Array<Awaited<ReturnType<typeof readDetail>> | null> = Array(links.length).fill(null);
  const failures: Array<{ id: string; error: string }> = [];
  let nextIndex = 0;
  let completed = 0;
  const detailStartedAt = Date.now();

  const worker = async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= links.length) return;
      const book = links[index];
      try {
        const response = await getHtmlWithRetry(book.url);
        const $ = cheerio.load(response.html);
        const fields = detailFields($);
        const systematik = firstField(fields, "Systematik");
        const resource = firstField(fields, "Ressource");
        const isbn = firstField(fields, "ISBN13", "ISBN") ??
          clean($("body").text()).match(/ISBN(?:13)?\s*([0-9Xx-]{10,17})/)?.[1] ?? null;
        const title = clean($("h1.page-title").first().text()) || book.title;
        const record = {
          id: book.id,
          url: response.url,
          title,
          catalogTitle: firstField(fields, "Titel"),
          mediaType: classifyMedia(
      resource,
      systematik,
      firstField(fields, "Datenträgertyp"),
      firstField(fields, "Inhaltstyp"),
      firstField(fields, "Medientyp")
    ),
          resource,
          systematik,
          author: firstField(fields, "Autor", "Autoren", "Verfasser", "Verfasserin", "Verfasser/-in", "Mitwirkende", "Geistiger Schöpfer", "Geistige/-r Schöpfer/-in", "Urheber"),
          contributors: contributorsFrom(fields),
          subjects: allFields(fields, "Schlagwörter"),
          interests: allFields(fields, "Interessenskreise"),
          isbn,
          isbn10: firstField(fields, "ISBN10"),
          publisher: firstField(fields, "Verlag", "Verlagsname"),
          publicationDate: firstField(fields, "Erscheinungsdatum"),
          publicationPlace: firstField(fields, "Erscheinungsort"),
          language: firstField(fields, "Sprache der Expression"),
          extent: firstField(fields, "Umfang"),
          edition: firstField(fields, "Ausgabebezeichnung"),
          carrierType: firstField(fields, "Datenträgertyp"),
          contentType: firstField(fields, "Inhaltstyp"),
          listPrice: firstField(fields, "Listenpreis"),
          rating: firstField(fields, "Bewertung"),
          antolin: firstField(fields, "Antolin"),
          description: firstField(fields, "Zusammenfassung des Inhalts", "Inhaltstext", "Inhalt", "Zusammenfassung", "Beschreibung", "Abstract", "Annotation", "Kurzbeschreibung"),
          fields,
          cover: readCover($),
          holdings: [],
          availability: null
        };
        records[index] = record;
      } catch (error) {
        failures.push({ id: book.id, error: error instanceof Error ? error.message : String(error) });
      } finally {
        completed++;
        if (completed % 250 === 0 || completed === links.length) {
          const elapsedSeconds = Math.round((Date.now() - detailStartedAt) / 1000);
          const recordsPerSecond = completed / Math.max(elapsedSeconds, 1);
          const remainingRecords = links.length - completed;
          console.log(JSON.stringify({
            phase: "detail-progress",
            completed,
            total: links.length,
            percent: Number((completed / links.length * 100).toFixed(1)),
            successful: completed - failures.length,
            failures: failures.length,
            elapsedSeconds,
            recordsPerSecond: Number(recordsPerSecond.toFixed(2)),
            estimatedRemainingSeconds: Math.round(remainingRecords / Math.max(recordsPerSecond, 0.001))
          }));
        }
        await new Promise(resolve => setTimeout(resolve, detailDelayMs));
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const books = records.filter((record): record is NonNullable<typeof record> => record !== null);
  const fieldLabelCounts = countBy(books.flatMap(book => book.fields.map(field => field.label)), label => label);
  const summary = {
    extractedAt: new Date().toISOString(),
    source: BASE,
    expectedCatalogPages: pageCount,
    advertisedCount,
    listingRecords: links.length,
    extractedRecords: books.length,
    failedRecords: failures.length,
    duplicateIds: links.length - new Set(links.map(book => book.id)).size,
    mediaTypes: countBy(books, book => book.mediaType ?? "Unbekannt"),
    unclassifiedRecords: books.filter(book => !book.mediaType).map(book => ({
      id: book.id, title: book.title, resource: book.resource, systematik: book.systematik,
      carrierType: book.carrierType, contentType: book.contentType,
      catalogMediaType: firstField(book.fields, "Medientyp"), fields: book.fields
    })),
    objectCarrierRecords: books.filter(book => book.carrierType === "Gegenstand").map(book => ({
      id: book.id, title: book.title, resource: book.resource, systematik: book.systematik,
      mediaType: book.mediaType, contentType: book.contentType, fields: book.fields
    })),
    resources: countBy(books, book => book.resource ?? "(leer)"),
    systematics: countBy(books, book => book.systematik ?? "(leer)"),
    carrierTypes: countBy(books, book => book.carrierType ?? "(leer)"),
    contentTypes: countBy(books, book => book.contentType ?? "(leer)"),
    fieldLabelCounts,
    coverage: {
      author: books.filter(book => book.author || book.contributors.length).length,
      publisher: books.filter(book => book.publisher).length,
      isbn: books.filter(book => book.isbn).length,
      subjects: books.filter(book => book.subjects.length).length,
      description: books.filter(book => book.description).length,
      cover: books.filter(book => book.cover).length
    }
  };

  const outputDir = resolve(process.cwd(), "../../data");
  await mkdir(outputDir, { recursive: true });
  await writeFile(resolve(outputDir, "catalog.json"), JSON.stringify({
    schemaVersion: 1,
    source: BASE,
    extractedAt: summary.extractedAt,
    total: books.length,
    books
  }, null, 2) + "\n", "utf8");
  await writeFile(resolve(outputDir, "catalog-report.json"), JSON.stringify({ ...summary, failures }, null, 2) + "\n", "utf8");
  console.log(JSON.stringify({ phase: "complete", ...summary, output: "data/catalog.json", report: "data/catalog-report.json" }, null, 2));

  if (failures.length > 0) {
    throw new Error(`Catalog extract completed with ${failures.length} failed detail pages. Snapshot and report were written; inspect data/catalog-report.json before publishing.`);
  }
}

async function main() {
  const [command = "inspect", query = "Internet", rawLimit = "3"] = process.argv.slice(2);
  if (command === "catalog-full") return catalogFull();
  if (command === "inspect") return inspect();
  if (command === "inspect-detail") return inspectDetail(query);
  if (command === "sample") return sample(query, Math.max(1, Math.min(10, Number(rawLimit) || 3)));
  if (command === "catalog-sample") {
    const pages = query.split(",").map(value => Number(value.trim())).filter(value => Number.isInteger(value) && value >= 0 && value <= 504);
    return catalogSample(pages.length ? pages : [0, 252, 504], Math.max(1, Math.min(5, Number(rawLimit) || 2)));
  }
  throw new Error("Commands: inspect | sample [query] [limit] | catalog-sample [pageIndexes] [limitPerPage] | catalog-full");
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
