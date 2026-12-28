# Product and implementation reference

For first-time setup, use the [development guide](development.md). For an overview, see [architecture](architecture.md).

## Configure a Fourthwall store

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

Instant Comfort Colors shirt previews use front/back photographs for all 50 downloaded colors in `src/assets/shirts`; `manifest.json` records the color names and source views. Only the selected photo is requested by the browser. The captured artwork uses the same placement calculation as the production export, mapped to separately calibrated front/back print areas on each photo. Unknown colors and other shirt templates retain the illustrated preview. The color selector still follows the template’s available colors and sizes. These local previews do not call Fourthwall or change the exported artwork; Checkout creates the hidden product and validates its production mockups without a separate customization render or review click. The local photographs remain an approximation of fabric and physical print appearance.

Local settings live in `.dev.vars`; they are **not uploaded** when deploying. For production:

| Setting                                                                                 | Where it belongs                        | Needed now?                                  |
| --------------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------- |
| `FOURTHWALL_USERNAME`, `FOURTHWALL_PASSWORD`                                            | Cloudflare Worker secrets               | Only for ordering                            |
| `FOURTHWALL_TEMPLATE_ID`, `FOURTHWALL_POSTER_TEMPLATE_ID`, `FOURTHWALL_CHECKOUT_DOMAIN` | `vars` in `wrangler.jsonc`, then deploy | Only for ordering                            |
| `FOURTHWALL_PROFIT_USD`                                                                 | `vars` in `wrangler.jsonc`              | Defaults to `3.50`                           |
| `ALCHEMY_API_KEY`                                                                       | Worker secret                           | Required for NFT listings and contract reads |

After the Worker exists, enter secrets through Cloudflare's Worker Settings → Variables and Secrets, or use `bunx wrangler secret put FOURTHWALL_USERNAME` and `bunx wrangler secret put FOURTHWALL_PASSWORD`. These commands prompt for the value; never put credentials in command arguments or Git. Keep ordinary configuration in `wrangler.jsonc`, because deployment replaces plain variables with the configured values. Add `ALCHEMY_API_KEY` as a Worker secret for production too; local `.dev.vars` values are not deployed.

The checkout value is a hostname, without `https://` or a path. `FOURTHWALL_PROFIT_USD` defaults to 3.50 and is the added profit margin, not the retail price. Change it in `wrangler.jsonc` or override it locally. Final price, shipping, and tax appear at Fourthwall checkout.

The studio shows a USD estimate before checkout: the selected color/size's current Fourthwall catalog cost plus the configured margin. The total estimate appears beside the material description in larger text, without a separate price row or cost breakdown. Shipping and taxes are calculated at checkout. Missing or non-USD catalog prices are shown as unavailable. Already-created designs keep their original Fourthwall price; the studio does not replace that price with today's estimate. Poster material details use Fourthwall's [Enhanced Matte Paper Poster specifications](https://products.fourthwall.com/enhanced-matte-paper-poster-printed): 189 g/m² matte paper, 0.26 mm thick, with water-based printing.

The home page is an infinite collection gallery with contextual level/zone search, token-ID and OpenSea-link entry, and adjustable grid density. The chosen zoom is saved in browser local storage and restored on return, clamped to the current viewport’s supported range. The indexed gallery loads 120 parcels per batch and starts fetching the next batch 1,200px before the end, with lazy-loaded thumbnails. Above the mobile breakpoint, search shrinks with the available header space so the parcel count and zoom controls stay on the same row. On mobile, the header keeps the wordmark and search on one row; active filters appear below, while the parcel count and density controls live in the search dropdown. Parcel links use `/?parcel=1674` and support browser back/forward. Selecting a parcel opens its contract-sourced artwork and playback/capture controls beside the existing gallery without navigating away. Only the selected artwork is animated; gallery stills are never used as print sources.

Pause/play, ±0.1-second stepping, and **Capture** are available immediately. Each capture replaces the current print image. Catalog and shirt-photo loading start while a parcel is open; the capture control stays busy until the selected photo and captured image are decoded, then opens **Your print**, a nonmodal side panel over the right-hand grid, or a bottom sheet on mobile. Product, color, size, print-side, and artwork placement selections are preserved when recapturing; previous mockups and checkout are cleared. Parcel details and playback controls share one row directly beneath the displayed artwork, even in tall windows. Controls become more compact in narrow player columns. The gallery scrolls independently beside the player, switching to a horizontal strip below it on narrow screens. There is no frame tray; capture preserves the source frame at full resolution. Use **Capture** again to reopen a dismissed print panel with a fresh capture. The mobile preview expands to fill spare drawer height without cropping, while short drawers scroll to keep the controls accessible. The mobile sheet opens at 95% of the screen height; drag its top handle to resize between 30% and 95%, or use the arrow keys, Home, and End while the handle is focused. Shirt/poster selection, product settings, production previews, and checkout all stay inside that panel. Closing it keeps the same player, gallery position, captured image, product settings, and prepared preview. The underlying explorer remains interactive. Selecting a different parcel or reloading starts a fresh local capture session; wallet saved designs remain available separately.

Choose **Shirt** or **Poster** above the product preview. Switching products keeps your captured image and clears the previous mockups/checkout. Posters have centered artwork with margins filled from the captured frame’s background color, using automatic maximum-fit placement; shirt colors and front/back controls are hidden.

Use the header search or gallery to switch parcels. The adjacent level and coordinates come from Alchemy NFT metadata; if that optional lookup is unavailable, the native artwork still loads. Choose **Front only** or **Back only**; front artwork uses 90% of the maximum fit, horizontally centered and aligned to the top of the print region. Back artwork keeps the full maximum fit, centered. Both preserve proportions without cropping. The color palette opens from the selected-color control, prefers opening upward on mobile, and chooses the available space on desktop. When necessary, it scrolls internally within the panel bounds. The download button in the playback controls exports the current captured image. **Saved designs** beside the connected wallet opens saved previews and checkouts directly. The list is scoped to the signed-in wallet and refreshes each time it opens. Placement preserves the artwork's proportions and stays within the selected region. The selected Comfort Colors tee supports `front_large` and `back_large`, both 2250 × 2700 pixels (15 × 18 inches).

The primary action is **Checkout** after capture. It saves the composed PNG, then starts the Cloudflare product Workflow directly using that saved image, region, color, and size. The Workflow uploads/registers the image if needed, creates the hidden product, validates its production mockups, and returns the selected variant’s checkout link. No separate customization or preview Workflow runs for a new checkout. This removes one render operation and the scheduler’s 16-second spacing between preview and product creation; product rendering and waits caused by other requests still take time.

The disabled button shows a centered spinner while working, with an accessible preparation label. A reassurance appears after 12 seconds; explicit rate-limit notices appear immediately. The local captured-frame preview stays visible through preparation and redirect, avoiding a gallery/layout swap. Returned production images appear in restored designs. Comfort Colors galleries show product-only front/back views, with the printed side first; model photos and extra angles stay hidden. Click a mockup to enlarge it. An unavailable production gallery blocks redirect and the checkout link. Restoring a saved design never initiates product creation or redirects without another explicit Checkout click. Legacy prepared previews can still proceed to checkout and reuse their registered artwork.

Changing frame, product, size, color, or print side invalidates the prepared design and checkout link. Browser back navigation cancels the browser's continuation; an already-submitted server job may still finish. Busy queues offer **Retry checkout** using the same saved design UUID and uploaded artwork. Explicit Fourthwall rate-limit rejections wait and retry through the shared scheduler. Ambiguous product-creation failures never retry automatically; the existing D1 claim and operator review state remain in place.

Local shirt placement was recalibrated on December 28, 2026 using user-supplied Fourthwall mockups of a 2250 × 2700 calibration PNG fitted to the entire front/back region. The references are 2000 × 2000 pixels; the bundled blank photos are 2048 × 2048 and use different views. Simply scaling the reference coordinates by image width would therefore be misleading.

| Measurement (pixels)                           | Front                   | Back                    |
| ---------------------------------------------- | ----------------------- | ----------------------- |
| Reference border, median left/top/right/bottom | 638 / 533 / 1361 / 1412 | 643 / 415 / 1354 / 1269 |
| Reference shoulder-top / hem                   | 275 / 1718              | 278 / 1723              |
| Blank photo shoulder-top / hem                 | 301 / 1733              | 312 / 1735              |
| Mapped region center X / top / width           | 1021 / 557 / 728        | 1021 / 447 / 702        |

The mapping aligns shoulder and hem landmarks vertically, derives width from the mapped border height at the print region's 15:18 aspect ratio, and centers the rectangle on the blank shirt body. For example, front height is `(1412 - 533) × (1733 - 301) / (1718 - 275) ≈ 872px`, giving a width of about 728px; back width is about 702px. The editor boundary and artwork overlay both use these calibrated rectangles. Production PNG dimensions and placement are unchanged.

This is an aspect-preserving rectangular approximation: Fourthwall's references warp the border around fabric folds, and the local blank views have different silhouettes. It is a maximum print-area guide, not an additional manufacturer-specified safety inset or a physical-size guarantee for every garment size/color. The supplied poster comparisons retain the existing aspect-preserving layout and margins. Browser tests verify adjusted front/back preview positions against the exported PNG; geometry tests cover corner and center placements at multiple scales.

Restoring a prepared design selects its saved product and settings. Restoring an older prepared shirt retrieves and caches its complete product image gallery. Saved designs retain their original uploaded artwork and placement. New parcels start at 90% maximum fit on shirt fronts and full maximum fit on backs and posters. Click or tap the captured artwork, or choose **adjust artwork**, to reveal the printable boundary and placement controls. Drag to move, pinch on touchscreens or drag a corner on desktop to resize, or use the scale slider (20–100% of maximum fit). Arrow keys nudge focused artwork, with Shift for larger steps. Artwork stays inside the printable area and snaps to its center. **Reset** restores the current side’s default; **Done**, Escape, or clicking outside exits editing. Front, back, and poster placements are retained separately while working with the same parcel, including recaptures; opening another parcel resets them. Placement edits invalidate any previously prepared design, and checkout exports a new PNG using the same geometry as the preview. Editing is disabled while checkout is pending. Restored designs without a local captured frame must be recaptured to edit. Local frame exploration and product option changes do not call Fourthwall.

**Real-store validation remains:** account API access, full-region placement, production mockup, hidden-product checkout, and a physical sample. The existing Terraform #1674 product was inspected through the read-only product API and returned 22 mockup images. Poster preview/export and preview-to-checkout are covered by automated tests; live calibration previews passed for 12 × 18 and 18 × 24; a physical sample still needs validation. Automated commerce checks use mocks and do not create products or orders. Product creation is documented as Beta. References: [design products](https://docs.fourthwall.com/guides/create-design-products), [direct checkout](https://docs.fourthwall.com/shop-apis/cart-checkout-endpoint).

## Frame capture

The original contract HTML runs in an opaque-origin sandbox with external connections blocked, wrapped by a shared playback bridge. Play/pause and 0.1-second stepping control JavaScript timers, animation frames, and CSS animations. Pointer and keyboard interaction remain enabled. The bridge records their targets and inputs alongside the random sequence for replay. A rolling in-memory history records glyphs and computed styles every 0.1 seconds, bounded by 20 seconds, 201 frames, and a 24 MiB serialized snapshot budget. Recent backward/forward steps show cached frames without restarting the renderer; captures of those frames use the same full-resolution exporter. Cached frames are read-only until playback resumes. Resuming from history, or stepping beyond the retained window, reconstructs the program in a second sandbox while keeping the selected frame visible. Failed reconstruction preserves the usable frame. A new gesture after resuming discards the abandoned future. History is released when switching parcels. Each new capture replaces the local print image.

Capture snapshots the frozen 32×32 DOM layout and computed styles, embeds the native fonts, and rasterizes that SVG/foreignObject snapshot at 10× resolution (3880×5600). This preserves browser font fallback and baseline layout. The artwork background is preserved. Shirt margins are transparent; poster margins match the captured background color. Preview and production PNG use the same placement calculation.

The exporter supports native `.r p` grid renderers and reports an explicit error for unrecognized structures. Live captures were exercised with the selected parcels; compatibility with every later renderer, mode, and browser is not established. Browser rasterizers can differ.

Frame details remain internal to the capture process; there is no separate metadata download in the UI. The PNG is the durable representation: elapsed time alone cannot reproduce animations using randomness. The R2 image associated with a saved design cannot be replaced by an upload retry.

## Deployment

Social previews use `public/og-image-v2.png`, the 1200 × 630 Lunchtype wordmark image rendered from `branding/parcel-wear-social-card.html`. Open Graph and Twitter card metadata are included directly in `index.html`, so crawlers do not need JavaScript. The absolute sharing URLs use `https://parcelwear.com`; update `og:url`, `og:image`, and `twitter:image` together if the canonical domain changes. Use a new image filename for future revisions to avoid stale cached previews.

Live site: **https://parcelwear.com** (also available at https://terraform-shirts.calebgcarithers.workers.dev). Deployed to Cloudflare Workers with D1, R2, the product Workflow, and hourly session cleanup. Ordering requires configured Fourthwall credentials, template, and checkout hostname. `bun run deploy` builds, applies pending remote D1 migrations, and deploys both Workflows. See [operations](operations.md) for resources, secrets, job recovery, and launch checks. Credentials remain server-side; never put them in `VITE_` variables. Secrets, build output, and local database state are ignored by Git.

The Cloudflare Vite plugin is pinned to the Wrangler-compatible 1.x series. Its 2.x series uses another configuration system; do not upgrade it independently of build/deploy configuration.

Artwork terms and implementation references are in [research](research.md). This is an independent tool, not an official Mathcastles project.

## License

Parcel Wear's original source code is available under the [MIT License](../LICENSE).

This license does not grant rights to Terraforms artwork, Fourthwall product images, or other third-party assets and dependencies. Those remain subject to their respective licenses and terms. It also does not grant trademark rights to the Parcel Wear or Mathcastles names and branding.

## Guest previews

Guest previews are private to an HttpOnly, SameSite=Strict cookie and expire from browser access after 12 hours. Existing session cleanup handles expiration; no database migration is needed. Guest upload admission is limited by IP (10 per hour) as well as the existing principal and write limits. The shared render scheduler remains in use. Previews never create a purchasable product.

At purchase the server authorizes access using the buyer’s guest or wallet session. Signed-in buyers can claim their own saved guest artwork or completed previews for wallet history before checkout, regardless of NFT ownership. Guests can proceed directly to checkout. Only claimed previews appear in wallet **Saved designs** across devices; unclaimed guest previews are temporary and their current editor state is not restored after a page reload. Expiring a guest session does not delete its stored PNG or design; storage retention remains an operator policy.

## Canonical artwork index

Local development connects `PARCEL_INDEX` and `PARCEL_MEDIA` to the live Cloudflare index through `remote: true` bindings. Run `bun run dev` with an authenticated Wrangler session, then refresh or load more to see completed parcels as indexing progresses. The commerce `DB` and uploaded-design `ARTWORK` bindings remain local. For isolated contributor fixtures, use `bun run dev:demo`; changing the live bindings is unnecessary. `bun run db:local` explicitly applies local migrations only.

Exploration and capture share one `tokenHTML` player in an opaque sandbox. Original artwork scripts, fonts, and drawing interactions run under a controlled timeline with recorded randomness and input events. This is instrumented playback, not untouched browser scheduling; matching exports to the displayed frame does not establish timing equivalence with an unmodified document. Live HTML, metadata and ownership are read at the same current block. Playback starts paused when reduced motion is enabled. The uninstrumented document helper is retained only as a fidelity-test reference, not a second application viewer.

A separate `parcel-wear-indexer` Worker owns collection indexing. D1 stores searchable metadata and resumable jobs; R2 stores content-addressed original HTML, SVG, raw tokenURI, decoded metadata and 776/1164px-wide PNG stills. The main app reads the index and serves only PNGs through an immutable, edge-cached endpoint. Empty indexes retain the Alchemy gallery fallback. Random selection uses `totalSupply`/`tokenByIndex`, so gaps in minted IDs cannot select a nonexistent parcel.

See [index operation and pilot results](operations.md#canonical-collection-index) and the [fidelity audit](artwork-fidelity-audit.md). Indexing has separate resources and no Fourthwall or wallet credentials. It cannot create products or orders.

## Site typography

The interface uses self-hosted Lunchtype 22 Regular from [fontalternative/lunchtype](https://github.com/fontalternative/lunchtype). Medium and Lunchtype 23 Regular Italic are available on demand. The regular WOFF2 is preloaded; all faces use `font-display: swap`. Files, pinned source revision, and the SIL Open Font License are in `public/fonts/lunchtype`. The shared `--font-ui` token controls interface text. Native Terraform artwork retains its own embedded typography.
