# Parcel Wear

An independent Terraforms print studio.

Local project: `~/Documents/projects/parcel-wear` · [GitHub](https://github.com/calebguy/parcel-wear).

Connect an Ethereum wallet, browse its parcels, play the native artwork, capture a moment, and prepare that frame for a shirt or poster.

A separate project from `shirt-everyday`: React + TypeScript + Vite, with a Cloudflare Worker, D1, R2, and Workflows. No contract writes, token approvals, or gas payments are requested.

## Run locally

Requires Node.js 22.18+ and Bun 1.3+.

```sh
bun install
cp .dev.vars.example .dev.vars
bun run dev
```

Open http://127.0.0.1:5174. Startup applies pending migrations to the local database before starting Vite, including after a database binding changes. Set `ALCHEMY_API_KEY` in `.dev.vars` before loading artwork or connecting a wallet. Enable **NFT API** and **Node API** on **Ethereum Mainnet** in the same Alchemy app. The server derives both API URLs from this one key; there is no separate RPC setting or public-provider fallback.

Wallet connection supports injected Ethereum wallets and EIP-6963 discovery, including wallet browsers. WalletConnect QR pairing is not included. Signing in creates a 12-hour session without initiating a transaction. Ownership is checked again before saving a print and creating a product.

Wallet listings exclusively use Alchemy’s NFT API (`getNFTsForOwner`), filtered to the Terraforms collection, with metadata, thumbnails, and 100 parcels per page. `ALCHEMY_API_KEY` is required for this gallery; a missing key or Alchemy failure does not trigger an onchain fallback. The source artwork always comes from the mainnet contract's `tokenHTML`; purchases use fresh `ownerOf` reads.

## Connect the new Fourthwall store

Preview/export work while ordering is disabled.

1. Create the new shop and obtain **Platform API** credentials with media/product access. A Storefront API token alone cannot create products.
2. The selected shirt is **Comfort Colors Garment-Dyed Heavyweight T-Shirt (DTG)**, template `pro_8be1acca2fe7403f89`, configured in `wrangler.jsonc`. Its available `front_large` print region is 2250 × 2700 pixels. Inspect current options with `bun run catalog pro_8be1acca2fe7403f89`; use `bun run catalog` to find other garments.
3. Set these values in the ignored `.dev.vars` file and restart the dev server:

```dotenv
FOURTHWALL_USERNAME="..."
FOURTHWALL_PASSWORD="..."
FOURTHWALL_TEMPLATE_ID="pro_8be1acca2fe7403f89"
FOURTHWALL_CHECKOUT_DOMAIN="your-shop.fourthwall.com"
```

The **Poster** option uses **Enhanced Matte Paper Poster**, template `pro_15bc29bc8a324d449d`, set as `FOURTHWALL_POSTER_TEMPLATE_ID` in `wrangler.jsonc`. It offers **5 × 7, 12 × 18, and 18 × 24 inches**, subject to Fourthwall availability. Each size uses its own full-page 300-DPI canvas: 1500 × 2100, 3600 × 5400, or 5400 × 7200 pixels. The larger sizes were checked with live Fourthwall calibration mockups: full borders and corner markers remained visible, and circles retained their proportions.

Fourthwall's template metadata exposes only the base 5 × 7 region; the tested larger sizes are explicitly defined in `shared/posters.ts`. Each export composites the original captured frame onto the selected page, never a previously resized poster. A 300-DPI canvas does not add detail beyond the captured artwork; physical sample validation remains advisable. Both the product and area must support backend rendering. The originally considered Premium Matte Art Print does not support the design pipeline.

Local settings live in `.dev.vars`; they are **not uploaded** when deploying. For production:

| Setting                                                                                 | Where it belongs                        | Needed now?                                  |
| --------------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------- |
| `FOURTHWALL_USERNAME`, `FOURTHWALL_PASSWORD`                                            | Cloudflare Worker secrets               | Only for ordering                            |
| `FOURTHWALL_TEMPLATE_ID`, `FOURTHWALL_POSTER_TEMPLATE_ID`, `FOURTHWALL_CHECKOUT_DOMAIN` | `vars` in `wrangler.jsonc`, then deploy | Only for ordering                            |
| `FOURTHWALL_PROFIT_USD`                                                                 | `vars` in `wrangler.jsonc`              | Defaults to `3.50`                           |
| `ALCHEMY_API_KEY`                                                                       | Worker secret                           | Required for NFT listings and contract reads |

After the Worker exists, enter secrets through Cloudflare's Worker Settings → Variables and Secrets, or use `bunx wrangler secret put FOURTHWALL_USERNAME` and `bunx wrangler secret put FOURTHWALL_PASSWORD`. These commands prompt for the value; never put credentials in command arguments or Git. Keep ordinary configuration in `wrangler.jsonc`, because deployment replaces plain variables with the configured values. Add `ALCHEMY_API_KEY` as a Worker secret for production too; local `.dev.vars` values are not deployed.

The checkout value is a hostname, without `https://` or a path. `FOURTHWALL_PROFIT_USD` defaults to 3.50 and is the added profit margin, not the retail price. Change it in `wrangler.jsonc` or override it locally. Final price, shipping, and tax appear at Fourthwall checkout.

The studio shows a USD estimate before preview: the selected color/size's current Fourthwall catalog cost plus the configured margin. The UI shows the total estimate without a cost breakdown. Shipping and taxes are calculated at checkout. Missing or non-USD catalog prices are shown as unavailable. Already-created designs keep their original Fourthwall price; the studio does not replace that price with today's estimate. Poster material details use Fourthwall's [Enhanced Matte Paper Poster specifications](https://products.fourthwall.com/enhanced-matte-paper-poster-printed): 189 g/m² matte paper, 0.26 mm thick, with water-based printing.

The studio starts with wallet connection and token-ID entry in the left column and a blank product preview with options in the right column. No parcel is preselected or fetched. Connecting a wallet lists its parcels for selection; manual token entry works without a wallet. Artwork and capture controls appear only after a selection, and **Resume last design** can reopen a saved design directly from the initial view.

Choose **Shirt** or **Poster** above the product preview. Switching products keeps your captured frames and clears the previous mockups/checkout. Posters have centered artwork with margins filled from the captured frame’s background color, with scale and position controls; shirt colors and front/back controls are hidden.

Use the Parcel selector above the artwork to switch parcels or enter a numeric token ID. The adjacent level and coordinates come from Alchemy NFT metadata; if that optional lookup is unavailable, the native artwork still loads. Choose **Front only** or **Back only**; optional placement controls stay collapsed until needed. Artwork scale and horizontal/vertical positioning live together under **Adjust**, and the color palette opens from the selected-color control. The download button above captured frames exports the selected frame. **Saved designs** beside the connected wallet opens saved previews and checkouts directly. The list is scoped to the signed-in wallet and refreshes each time it opens. Placement preserves the artwork's proportions and stays within the selected region. The selected Comfort Colors tee supports `front_large` and `back_large`, both 2250 × 2700 pixels (15 × 18 inches).

The primary action appears after capture, asks for the owner’s wallet when needed, and changes to **Update preview** when a generated design is edited. **Preview** saves the composed PNG and runs a preview Workflow using Fourthwall's customization API. It does not create a purchasable product. The main preview shows the returned image gallery, with thumbnails and full-size image links. Comfort Colors shirt galleries show only the reviewed product-only photos (flat lays, close-ups, and ghost mannequins); model photos are hidden in new and restored previews. New previews include both sides, showing the unprinted side blank, for fourteen approved views. Older single-side previews retain eight front or six back views until a new preview is generated. Poster galleries are unchanged. Rendering happens on demand, not on every slider movement.

After reviewing the gallery, **Checkout** creates a hidden product using the same uploaded image, region, color, and size, then takes you to Fourthwall automatically. Click the large mockup to enlarge it. Scale and position are baked into transparent margins in the PNG with `FULL_REGION`. Changing the frame, product, or any size/color/placement setting invalidates the preview and checkout link. Explicit Fourthwall rate-limit rejections wait and retry through the shared scheduler. Ambiguous product-creation failures never retry automatically.

Restoring a prepared design selects its saved product and settings. Restoring an older prepared shirt retrieves and caches its complete product image gallery. Local frame exploration and placement editing do not call Fourthwall.

**Real-store validation remains:** account API access, full-region placement, production mockup, hidden-product checkout, and a physical sample. The existing Terraform #1674 product was inspected through the read-only product API and returned 22 mockup images. Poster preview/export and preview-to-checkout are covered by automated tests; live calibration previews passed for 12 × 18 and 18 × 24; a physical sample still needs validation. Automated commerce checks use mocks and do not create products or orders. Product creation is documented as Beta. References: [design products](https://docs.fourthwall.com/guides/create-design-products), [direct checkout](https://docs.fourthwall.com/shop-apis/cart-checkout-endpoint).

## Frame capture

The native document runs in an opaque-origin sandbox with external connections blocked. Play/pause and 0.1-second stepping control JavaScript timers, animation frames, and CSS animations. Compare up to five captures locally.

Capture reads the frozen 32×32 glyph layout and computed colors and draws with the loaded embedded font at 10× resolution: 3880×5600 for the original renderer. The artwork background is preserved. Shirt margins are transparent; poster margins match the captured background color. Preview and production PNG use the same placement calculation.

The exporter supports native `.r p` grid renderers and reports an explicit error for unrecognized structures. Live captures were exercised with the selected parcels; compatibility with every later renderer, mode, and browser is not established. Browser rasterizers can differ.

Frame details remain internal to the capture process; there is no separate metadata download in the UI. The PNG is the durable representation: elapsed time alone cannot reproduce animations using randomness. The R2 image associated with a saved design cannot be replaced by an upload retry.

## Verification

```sh
bun run lint
bun run test
bunx playwright install chromium
bun run test:e2e
bun run build
```

Tests cover request boundaries, placement, template/variant mapping, rate-limit concurrency, duplicate creation requests, animation freezing, stepping, export, mobile layout, wallet authentication, nonce replay, and UI checkout with mocked commerce responses. They never create Fourthwall products or pay for orders.

Optional network-dependent smoke check with the dev server running:

```sh
node scripts/inspect-local.mjs 1674
```

This loads real Ethereum artwork and writes inspection images to `/tmp/terraform-*.png`. Use `1679` or `4795` for the other initial parcels.

## Deployment

Social previews use `public/og-image-v1.png`, the approved 1200 × 630 wordmark image. Open Graph and Twitter card metadata are included directly in `index.html`, so crawlers do not need JavaScript. The absolute sharing URLs use `https://parcelwear.com`; update `og:url`, `og:image`, and `twitter:image` together if the canonical domain changes. Use a new image filename for future revisions to avoid stale cached previews.

Live site: **https://parcelwear.com** (also available at https://terraform-shirts.calebgcarithers.workers.dev). Deployed to Cloudflare Workers with D1, R2, the product Workflow, and hourly session cleanup. Ordering requires configured Fourthwall credentials, template, and checkout hostname. `bun run deploy` builds, applies pending remote D1 migrations, and deploys both Workflows. See [operations](docs/operations.md) for resources, secrets, job recovery, and launch checks. Credentials remain server-side; never put them in `VITE_` variables. Secrets, build output, and local database state are ignored by Git.

The Cloudflare Vite plugin is pinned to the Wrangler-compatible 1.x series. Its 2.x series uses another configuration system; do not upgrade it independently of build/deploy configuration.

Artwork terms and implementation references are in [research](docs/research.md). This is an independent tool, not an official Mathcastles project.

## License

Parcel Wear's original source code is available under the [MIT License](LICENSE).

This license does not grant rights to Terraforms artwork, Fourthwall product images, or other third-party assets and dependencies. Those remain subject to their respective licenses and terms. It also does not grant trademark rights to the Parcel Wear or Mathcastles names and branding.
