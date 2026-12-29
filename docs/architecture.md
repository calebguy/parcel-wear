# Architecture

React handles browsing, playback, and print composition. A Cloudflare Worker serves the API and checkout workflows. A separate Worker maintains the collection index. Fourthwall handles payment and fulfillment.

| Location           | Responsibility                                                    |
| ------------------ | ----------------------------------------------------------------- |
| `src/components/`  | Gallery, player, editor, and product previews                     |
| `src/render/`      | Sandboxed artwork, controlled timeline, and frame history         |
| `src/lib/print.ts` | Capture types and print composition                               |
| `worker/`          | API, private sessions/designs, and Fourthwall workflows/scheduler |
| `shared/`          | Types, validation, product geometry, and mockup mappings          |
| `indexer/`         | Collection reads, queued rendering, and index migrations          |
| `migrations/`      | Commerce database migrations                                      |
| `demo/`, `tests/`  | Synthetic fixtures and isolated checks                            |

## Artwork and printing

The gallery reads metadata from `PARCEL_INDEX` (D1) and PNG thumbnails from `PARCEL_MEDIA` (R2). Selecting a parcel fetches current contract `tokenHTML` through Alchemy. Only the selected artwork animates, inside an opaque-origin iframe with external connections blocked.

The player controls JavaScript timers, animation frames, and CSS animation. It records randomness and interactions for replay and keeps bounded frame history. Capture exports the displayed 32×32 glyph grid, computed styles, and embedded fonts at 3880×5600. Unsupported structures fail explicitly. A gallery thumbnail is never a print source; token ID and elapsed time alone cannot reproduce a random frame.

The editor and export share placement calculations. Shirt fronts start centered at 90% maximum fit; backs use full fit. Each side has independent placement, and empty sides are omitted. Shirt margins are transparent; poster margins use the captured background. Geometry and photo calibration live in `shared/` and the preview components. Local previews approximate physical placement, fabric, and color.

## Shirt calibration

The 2000×2000 Fourthwall calibration mockups and bundled 2048×2048 blank photos use different views. Align shoulder/hem landmarks rather than scaling coordinates by image width alone.

| Measurement (pixels)                   | Front                   | Back                    |
| -------------------------------------- | ----------------------- | ----------------------- |
| Reference border left/top/right/bottom | 638 / 533 / 1361 / 1412 | 643 / 415 / 1354 / 1269 |
| Reference shoulder-top / hem           | 275 / 1718              | 278 / 1723              |
| Blank photo shoulder-top / hem         | 301 / 1733              | 312 / 1735              |
| Mapped region center X / top / width   | 1021 / 557 / 728        | 1021 / 447 / 702        |

Scale the reference border height by the ratio of blank/reference shoulder-to-hem distances, derive width at the 15:18 print aspect ratio, and center on the shirt body. This rectangle is a maximum print-area approximation, not a manufacturer safety inset. Fabric folds and garment sizes can change physical appearance.

## Checkout

1. The browser composes one PNG per included print region and uploads it under a stable design UUID.
2. `DB` stores private session/design metadata; `ARTWORK` (R2) stores immutable PNGs.
3. Checkout queues a Product Workflow directly. The workflow claims the design, registers media, and creates one hidden Fourthwall product through the shared scheduler.
4. It validates the selected variant's production mockups before releasing the checkout URL.

Editing the image, placement, product, size, color, or included sides invalidates the prepared design. Flipping the viewed side alone does not. Guests use HttpOnly sessions; optional wallet sign-in enables saved designs. Purchasing requires neither ownership nor a wallet transaction. See [operations](operations.md#checkout-recovery) before changing retries or workflow state.

## Rendering validation

Export comparisons cover selected legacy/V1/V2 fixtures, not every renderer or mode. Matching a paused export to the displayed frame does not prove equivalence with untouched browser scheduling. There is no verified universal loop duration, and browser rasterizers can differ.

For a live, read-only comparison, configure the Alchemy key, install Chromium, and run:

```sh
bun scripts/fetch-artwork-fidelity.mjs .artwork-audit/fixtures
bun run dev
# In another terminal:
bun scripts/check-artwork-fidelity.mjs
```

The fetcher accepts an optional block number after the output directory. Results and source hashes are written under ignored `.artwork-audit/`. Automated fixtures do not replace physical sample prints.
