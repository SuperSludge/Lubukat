import * as cheerio from "cheerio";

const BASE = "https://ludesch.litkatalog.eu";
const SEARCH = new URL("/litterare/simple_search", BASE).toString();
const UA = "LuderaCatalogResearch/0.1 (public catalog sample)";

type BookLink = { id: string; url: string; title: string };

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

function detailFields($: cheerio.CheerioAPI) {
  const fields: { label: string; value: string }[] = [];
  const add = (label: string, value: string) => {
    label = clean(label); value = clean(value);
    if (label && value && label !== value) fields.push({ label, value });
  };
  $("dt").each((_, el) => add($(el).text(), $(el).next("dd").text()));
  $("tr").each((_, el) => {
    const cells = $(el).children("th,td");
    if (cells.length > 1) add(cells.first().text(), cells.slice(1).text());
  });
  return [...new Map(fields.map(f => [`${f.label}|${f.value}`, f])).values()];
}

function detailDiagnostics($: cheerio.CheerioAPI) {
  const bibliographicLabels = /^(ISBN(?:\s*13)?|Autor(?:en)?|Verfasser(?:in)?|Herausgeber|Mitwirkende|Verlag|Erscheinungsjahr|Jahr|Medienart|Medientyp|Systematik|Signatur|Schlagwort(?:e)?|Beschreibung|Inhalt|Reihe|Sprache|Umfang|Zielgruppe|Format|Titel)\s*:?$/i;
  const labelNodes: { label: string; tag: string; className: string | null; parentTag: string; parentClass: string | null; adjacentText: string[] }[] = [];
  $("body *").each((_, el) => {
    if (labelNodes.length >= 60) return;
    const node = $(el);
    if (node.children().length > 0) return;
    const label = clean(node.text());
    if (!bibliographicLabels.test(label)) return;
    const parent = node.parent();
    const adjacentText = [
      clean(node.next().text()),
      clean(parent.children().not(node).text())
    ].filter(Boolean).map(value => value.slice(0, 180));
    labelNodes.push({
      label,
      tag: el.tagName.toLowerCase(),
      className: node.attr("class") ?? null,
      parentTag: (parent.get(0)?.tagName ?? "").toLowerCase(),
      parentClass: parent.attr("class") ?? null,
      adjacentText
    });
  });

  const containerCounts = new Map<string, number>();
  $("main, article, #content, #main, .node, .content, [class*='detail'], [class*='record']").each((_, el) => {
    const node = $(el);
    const key = el.tagName.toLowerCase() + "#" + (node.attr("id") ?? "") + "." + (node.attr("class") ?? "").trim().replace(/\s+/g, ".");
    containerCounts.set(key, (containerCounts.get(key) ?? 0) + 1);
  });

  return {
    headings: $("h1,h2,h3,h4").map((_, el) => ({
      tag: el.tagName.toLowerCase(),
      className: $(el).attr("class") ?? null,
      text: clean($(el).text()).slice(0, 160)
    })).get().slice(0, 30),
    candidateContainers: [...containerCounts.entries()].slice(0, 40).map(([selector, count]) => ({ selector, count })),
    bibliographicLabelNodes: labelNodes,
    images: $("img[src]").map((_, el) => ({
      alt: ($(el).attr("alt") ?? "").slice(0, 120),
      className: $(el).attr("class") ?? null,
      srcPath: (() => {
        try { return new URL($(el).attr("src")!, BASE).pathname; }
        catch { return null; }
      })()
    })).get().slice(0, 20)
  };
}

async function readDetail(book: BookLink) {
  const response = await getHtml(book.url);
  const $ = cheerio.load(response.html);
  const text = clean($("body").text());
  return {
    id: book.id,
    url: response.url,
    title: clean($("h1").first().text()) || book.title,
    availability: text.match(/Nicht verfügbar|Verfügbar|Entliehen/i)?.[0] ?? null,
    isbn: text.match(/ISBN(?:13)?\s*([0-9Xx-]{10,17})/)?.[1] ?? null,
    fields: detailFields($),
    images: [...new Set($("img[src]").map((_, el) => absolute($(el).attr("src")!)).get())].slice(0, 10),
    textLength: text.length,
    diagnostics: detailDiagnostics($)
  };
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

async function sample(query: string, limit: number) {
  const result = await searchBooks(query, limit);
  const books = [];
  for (const book of result.books) {
    books.push(await readDetail(book));
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  console.log(JSON.stringify({ query, resultCount: result.count, searchUrl: result.url, extracted: books.length, books }, null, 2));
}

async function main() {
  const [command = "inspect", query = "Internet", rawLimit = "3"] = process.argv.slice(2);
  if (command === "inspect") return inspect();
  if (command === "sample") return sample(query, Math.max(1, Math.min(10, Number(rawLimit) || 3)));
  throw new Error("Commands: inspect | sample [query] [limit]");
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
