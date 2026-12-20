import * as cheerio from "cheerio";

const SEARCH_URL = "https://ludesch.litkatalog.eu/litterare/simple_search";

type FormField = {
  tag: string;
  type: string | null;
  name: string | null;
  value: string | null;
  id: string | null;
};

async function inspectSearchPage(): Promise<void> {
  const response = await fetch(SEARCH_URL, {
    headers: {
      "user-agent": "LuderaCatalogResearch/0.1 (catalog structure inspection)"
    },
    signal: AbortSignal.timeout(30_000)
  });

  if (!response.ok) {
    throw new Error(\`LITTERAre returned HTTP \${response.status} \${response.statusText}\`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  const forms = $("form").map((_, element) => {
    const form = $(element);
    const fields: FormField[] = form.find("input, select, textarea, button")
      .map((__, field) => {
        const item = $(field);
        return {
          tag: field.tagName.toLowerCase(),
          type: item.attr("type") ?? null,
          name: item.attr("name") ?? null,
          value: item.attr("value") ?? null,
          id: item.attr("id") ?? null
        };
      })
      .get();

    return {
      action: form.attr("action") ?? null,
      method: (form.attr("method") ?? "get").toUpperCase(),
      id: form.attr("id") ?? null,
      fields
    };
  }).get();

  const links = $("a[href]").map((_, element) => {
    const link = $(element);
    return {
      text: link.text().replace(/\s+/g, " ").trim().slice(0, 120),
      href: link.attr("href") ?? ""
    };
  }).get();

  const report = {
    inspectedUrl: SEARCH_URL,
    finalUrl: response.url,
    status: response.status,
    contentType: response.headers.get("content-type"),
    pageTitle: $("title").first().text().trim(),
    pageHeading: $("h1, h2").map((_, element) => $(element).text().replace(/\s+/g, " ").trim()).get(),
    forms,
    tables: $("table").length,
    tableRows: $("tr").length,
    linksCount: links.length,
    links: links.slice(0, 150),
    paginationCandidates: links.filter(link =>
      /page|seite|next|weiter|\b[0-9]+\b/i.test(link.text) ||
      /page|seite|offset|start=/i.test(link.href)
    ),
    htmlLength: html.length
  };

  process.stdout.write(\`\${JSON.stringify(report, null, 2)}\n\`);
}

const command = process.argv[2] ?? "inspect";

if (command !== "inspect") {
  throw new Error(\`Unknown command: \${command}. Available command: inspect\`);
}

inspectSearchPage().catch(error => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
