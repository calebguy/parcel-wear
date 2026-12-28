# Architecture

Parcel Wear has three runtimes: a React application, the storefront API Worker, and a separate collection-indexing Worker. The browser produces the print PNG; Fourthwall creates the product and handles checkout and fulfillment.

```mermaid
flowchart LR
  Indexer[Indexer Worker] -->|reads token metadata and artwork| Chain[Ethereum / Alchemy]
  Indexer --> Index[(Gallery D1 + R2)]
  UI[React gallery and player] -->|gallery queries and thumbnails| API[Storefront Worker]
  API --> Index
  API -->|live tokenHTML| Chain
  UI -->|sandbox playback and capture| PNG[Captured PNG]
  PNG -->|private session upload| API
  API --> Designs[(Commerce D1 + artwork R2)]
  API --> Workflow[Product Workflow]
  Workflow --> Scheduler[D1 request scheduler]
  Scheduler --> Fourthwall[Fourthwall Platform API]
  Workflow -->|validated mockups and checkout URL| Designs
  UI -->|redirect when ready| Checkout[Fourthwall checkout]
```

## Code map

| Location                                       | Responsibility                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/App.tsx`                                  | Selected parcel, capture, product settings, saved design, and checkout state       |
| `src/components/`                              | Gallery/search, animation player, print panel, previews, and controls              |
| `src/render/`                                  | Opaque sandbox document, playback bridge, and bounded frame history                |
| `src/lib/print.ts`                             | Captured frame types, placement, print composition, and downloads                  |
| `worker/index.ts`                              | HTTP routing, authentication boundaries, and scheduled cleanup                     |
| `worker/ethereum.ts`                           | Live mainnet artwork and metadata reads through Alchemy                            |
| `worker/parcel-index.ts`                       | Gallery filtering/pagination and canonical media responses                         |
| `worker/designs.ts`                            | Private design upload/access and workflow admission                                |
| `worker/product-workflow.ts`                   | Durable product creation and checkout preparation                                  |
| `worker/fourthwall-scheduler.ts`               | Shared rate limits and request coordination                                        |
| `shared/`                                      | Cross-runtime types, template geometry, mockup rules, and canonical metadata       |
| `indexer/`                                     | Separate indexing Worker, queue consumers, thumbnail rendering, and migrations     |
| `migrations/`                                  | Commerce/session schema                                                            |
| `demo/`                                        | Synthetic fixture generator, sample catalog, local seed, and read-only demo Worker |
| `tests/unit/`, `tests/browser/`, `tests/demo/` | Unit rules, real local API boundaries/mocked UI commerce, and demo integration     |

## From gallery to capture

The indexed gallery reads searchable metadata from `PARCEL_INDEX` (D1) and serves cached PNG stills from `PARCEL_MEDIA` (R2). If the live index is empty, the live API can use the Alchemy gallery fallback. That is unrelated to demo mode; the application never silently substitutes synthetic artwork for a failed live request.

Selecting a live parcel retrieves its current contract-sourced `tokenHTML`. The HTML runs in an opaque-origin iframe with external connections blocked. A playback bridge controls timers, animation frames, and CSS animation and records interaction/randomness for replay. Recent history is bounded in memory. Only the selected parcel animates.

Capture freezes the displayed frame and exports its 32×32 DOM grid, computed styles, and embedded fonts through SVG/foreignObject at 3880×5600. The captured PNG is the durable representation: a token ID and elapsed time alone cannot reproduce randomness. The gallery still is never the print source. See the [fidelity audit](artwork-fidelity-audit.md) for validation limits.

The app starts fetching catalog options and the selected shirt photograph while the parcel is open. After capture, it waits for the photograph and captured image to decode before revealing the print panel. Client-side shirt and poster previews share placement calculations with export. They are placement illustrations, not guarantees of physical fabric appearance or print color.

## From capture to checkout

1. The browser composes the captured frame into the selected template's print region. Guest session setup can run concurrently.
2. It uploads the exact PNG with a stable design UUID. D1 stores design/session metadata; R2 stores the image. A retry cannot replace the stored PNG.
3. The buyer's single checkout action queues a Product Workflow directly. It does not first run a separate customization preview.
4. The workflow claims creation, uses the shared D1 scheduler, uploads/registers media as needed, creates the hidden product, and validates the selected variant's production mockups.
5. The browser polls design status and redirects to the returned checkout URL when ready. Fourthwall handles payment, shipping, taxes, and fulfillment.

Frame, product, size, color, or side changes invalidate the prepared checkout. Explicit upstream HTTP 429 rejections can retry through the scheduler; ambiguous creation failures require reconciliation. Legacy preview workflows remain supported for existing integrations. Detailed state and recovery rules are in [operations](operations.md#durable-product-creation-and-recovery).

## Authentication and storage boundaries

Checkout is open to guests. Wallet authentication is optional SIWE; it enables wallet-scoped saved designs and requests no contract transaction. Guest designs are private to their HttpOnly session. Uploaded artwork and checkout state are server-authorized rather than exposed through public gallery URLs.

`DB` and `ARTWORK` serve commerce; `PARCEL_INDEX` and `PARCEL_MEDIA` serve the gallery. The indexer has its own deployment and does not receive wallet or Fourthwall credentials. Changes to gallery indexing should not modify checkout state.

## Development boundaries

| Mode       | Frontend / renderer              | Backend                                                        | State                                                             |
| ---------- | -------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| Live `dev` | Shared real application          | Storefront Worker + configured services                        | Existing remote gallery, local commerce                           |
| `dev:demo` | Same application/player/exporter | Demo read-only API + shared gallery query                      | Synthetic fixtures in isolated local D1; generated SVG thumbnails |
| `dev:test` | Same application/player/exporter | Production Storefront Worker; commerce HTTP mocked by UI tests | Isolated local D1/R2/Workflows                                    |

`vite.config.ts` selects explicit config files for demo/test modes and disables remote bindings there. Default dev/build continues to use `wrangler.jsonc`. The demo has no commerce workflow bindings and rejects API writes. Its `demo: true` config flag enables sample catalog controls and labels the experience; it does not enable ordering.

Browser tests exercise private design access against the local Worker, and mock external commerce for UI scenarios. Demo tests use the demo API without route fixtures and block external browser requests. Neither replaces physical print validation or live-artwork compatibility checks.

## Hosted PR previews

Cloudflare Workers Builds creates native previews under `terraform-shirts` from the normal app build. `APP_MODE=preview` routes the shared Worker entry point to `worker/pr-preview.ts`. Public gallery, artwork, and catalog reads go through the production site’s read-only HTTP API; there are no production storage bindings or service secrets. Separate preview D1 handles rate limits and R2 caches public responses. Captures and downloads stay in the browser. Writes, sign-in, and checkout are disabled. Changes to the production API itself must be tested locally; this preview wrapper does not execute those routes. See [PR previews](previews.md) for deployment and review rules.
