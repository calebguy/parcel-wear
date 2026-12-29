# Operations

Maintainer reference. Contributor setup and checks are in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Configuration

The storefront Worker retains the resource name `terraform-shirts`; the public site is https://parcelwear.com. Bindings and resource IDs are in `wrangler.jsonc`. A new account needs its own D1/R2 resources and updated IDs. The indexer has separate configuration in `indexer/wrangler.jsonc`.

| Setting                                                   | Purpose                                          |
| --------------------------------------------------------- | ------------------------------------------------ |
| `ALCHEMY_API_KEY`                                         | Secret; Ethereum Mainnet NFT and Node API access |
| `FOURTHWALL_USERNAME`, `FOURTHWALL_PASSWORD`              | Secrets; Platform API media/product access       |
| `FOURTHWALL_TEMPLATE_ID`, `FOURTHWALL_POSTER_TEMPLATE_ID` | Supported product templates                      |
| `FOURTHWALL_CHECKOUT_DOMAIN`                              | Store hostname, without scheme or path           |
| `FOURTHWALL_PROFIT_USD`                                   | Markup over production cost, before payment fees |

Local secrets go in ignored `.dev.vars`; production secrets go in Worker settings or `bunx wrangler secret put <NAME>`. Local secrets are not deployed. Keep non-secret production variables in Wrangler config and never expose credentials through `VITE_` variables. A Storefront API token cannot create products.

Use `bun run catalog` to inspect templates. Available regions, sizes, colors, and backend-rendering support must match the integration. Template-specific poster geometry, shirt calibration, and curated mockup mappings need revalidation when changing templates or photography; do not infer new dimensions from the UI.

The configured $5 markup is not guaranteed net profit. The two-sided Comfort Colors estimate adds $5.95 to the one-print base cost; this is a calibrated allowance, not a live quote for every variant. Fourthwall determines actual production cost, shipping, taxes, and fees. Revalidate estimates when catalog prices change.

## Production deployment

```sh
bun run deploy
```

This builds, applies remote commerce migrations, and deploys. Cloudflare Builds should use `bun run build` as the build command and `bun run deploy` as the production deploy command. Plain `wrangler deploy` does not migrate D1; local migrations do not update production.

To inspect pending commerce migrations:

```sh
bunx wrangler d1 migrations list DB --remote
```

Before deploying incompatible workflow changes, drain or reconcile active old-version jobs. Migration `0004_design_prints.sql` supports immutable front/back print manifests; old single-print rows remain readable. Never reset an uncertain creation job to work around a migration.

## Checkout recovery

Preserve design UUID reuse, immutable uploads, private session authorization, atomic D1 claims, and per-attempt `workflow_id` fencing. Both print sides belong to one product request; registered media IDs are checkpointed for safe retries. Legacy preview workflows remain supported, but new checkout must not run a separate customization preview first.

Only an explicit upstream HTTP 429 rejection permits automatic product-creation retry through the shared scheduler. A timeout or lost response may mean the product already exists. Ambiguous failures enter `review`; never blindly replay the POST.

For a stuck design:

1. Find its D1 row by full design UUID and inspect the persisted Workflow ID, step history, and scheduler records.
2. Look for the product in Fourthwall; its name includes the first eight UUID characters. If present, verify artwork/variant and recover its mockups and checkout URL.
3. Allow another creation attempt only after establishing that no product was created and no request is in flight. Reuse the saved design and media.

The D1 scheduler shares pacing/cooldowns across workflows and prioritizes waiting checkouts. Admission is bounded to five minutes; requests already in flight may finish later. Inspect `worker/fourthwall-scheduler.ts` for current limits. Hidden products are unlisted, not private, and count toward catalog limits. Automated product archival and reconciliation are not implemented. Expired guest sessions do not delete stored artwork; retention needs an operator policy.

## Collection index

`indexer/wrangler.jsonc` owns the index D1, media R2, job/dead-letter queues, and Browser Run binding. It requires Alchemy access but no commerce credentials.

```sh
bun run index:deploy
bun run index:start --count 5
bun run index:status
```

Start with a bounded sample. `--full` requests all minted tokens; `--block <number>` pins a snapshot; `--tokens 1674,40,48,1,11` selects specific tokens. Enumeration uses `totalSupply`/`tokenByIndex`, not contiguous IDs. Existing token/block jobs are retained, including failures. An `enumerated` run means scheduling is complete, not that rendering succeeded: inspect failed jobs and the dead-letter queue too.

Deploy the storefront separately when changing its index bindings. Apply `PARCEL_INDEX` remote migrations before its first use. Refresh polling revalidates existing parcels, but newly minted tokens require another enumeration run. Thumbnails use scripts-disabled, fonts-loaded, CSS-frame-zero SVG rendering; originals stay private. Keep indexing isolated from commerce and previews.

## PR previews

Cloudflare Workers Builds creates native branch previews under `terraform-shirts`; GitHub Actions only runs checks. Enable Preview Builds with `bun run build` and `npx wrangler preview`. Use the root `previews` configuration and keep Previews Base secrets empty. Never use `bun run deploy` for previews.

`APP_MODE=preview` selects `worker/pr-preview.ts`: an allowlisted, read-only proxy to public production APIs. Gallery, playback, capture, product controls, and downloads work; uploads, sign-in, history, and checkout are disabled. Backend commerce changes need local tests.

Preview D1 and R2 are both named `parcel-wear-pr-previews`, separate from production and shared between branch previews. Apply approved migrations from `preview/migrations` explicitly; branch builds must not run production migrations. Retain these resources even though the former standalone preview Worker is retired. Review outside contributions before deploying them, keep production credentials inaccessible, and require CI before merging.

## Assets and rights

The code license does not grant rights to Terraforms artwork or Fourthwall photos. Confirm applicable artwork/fulfillment permissions separately; historical research is not permission to commercialize every token. The [deployed contract source](https://etherscan.io/address/0x4E1f41613c9084FdB9E34E11fAE9412427480e56#code) is a reference, not a substitute for checking current terms.

Keep font license notices intact. Social metadata in `index.html` uses `public/og-image-v2.png`, generated from `branding/parcel-wear-social-card.html`; update the image filename and metadata together when replacing it.
