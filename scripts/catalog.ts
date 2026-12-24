import { parseGarment, parsePoster } from '../worker/fourthwall';
const api = 'https://api.fourthwall.com/open-api/v1.0';
const id = process.argv[2];
if (id) {
  const response = await fetch(`${api}/product-templates/${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error(`Template request failed (${response.status}).`);
  const template = (await response.json()) as { category: string };
  const product =
    template.category === 'Home & Living/Wall Art' ? parsePoster(template) : parseGarment(template);
  console.log(JSON.stringify(product, null, 2));
} else {
  type Template = {
    productId: string;
    name: string;
    category: string;
    supportsBackendRendering: boolean;
    productionMethod: string;
  };
  const templates: Template[] = [];
  let total = Infinity;
  for (let pageNumber = 1; templates.length < total && pageNumber <= 100; pageNumber++) {
    const response = await fetch(`${api}/product-templates/page/${pageNumber}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
    const page = (await response.json()) as { results: Template[]; total: number };
    templates.push(...page.results);
    total = page.total;
    if (!page.results.length) break;
  }
  console.table(
    templates
      .filter(
        (item) =>
          item.supportsBackendRendering &&
          ((['DTG', 'DTFX'].includes(item.productionMethod) && /t-shirt|tee/i.test(item.name)) ||
            (item.productionMethod === 'PRINTED' && /poster/i.test(item.name))),
      )
      .map(({ productId, name, productionMethod }) => ({ productId, name, productionMethod })),
  );
  console.log(
    `Fetched ${templates.length} of ${total} templates. Inspect a candidate with: bun run catalog <productId>`,
  );
}
