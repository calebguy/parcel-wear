# Terraforms artwork fidelity audit

Initial read-only audit, 25 December 2026. The original findings below describe the pre-change implementation; see the implementation verification at the end for the subsequent fixes.

## Decision

Use the main Terraforms contract's `tokenHTML(tokenId)` as the source for the live explorer. Keep the supplied scripts, embedded fonts, timing and interaction intact inside an isolated frame. Load live HTML for the opened parcel, rather than every gallery tile.

Index metadata and cache contract-sourced gallery stills separately. A thumbnail is a representation of the parcel, not a substitute for its interactive artwork. Do not build the cache from Alchemy's small marketplace thumbnails, and do not assume every `tokenSVG()` response is static.

Keep the print editor's pause/step/replay controls separate from the native explorer. The existing export closely reproduces several tested frames, but a mixed-font glyph-positioning discrepancy must be resolved before claiming universal pixel fidelity.

## Evidence and scope

All HTML, SVG and token metadata were read directly from `0x4e1f41613c9084fdb9e34e11fae9412427480e56` at block **26710424**, hash `0x3056d7edbf85088abe6ca2ed40187dd34c18bd6e488cb9dc948333e9025560d0`, timestamp **2026-12-25T22:42:47Z**. No seed, decay, canvas, status or renderer override was used. The contract selected each parcel's renderer.

The sample set deliberately includes antenna-on daydream and saved-drawing modes, as well as legacy, V1 and antenna-off V2 paths:

| Parcel | Selected renderer | Mode             | Antenna | Native HTML        | Export at editor time 3 seconds |
| ------ | ----------------- | ---------------- | ------- | ------------------ | ------------------------------- |
| 1674   | Legacy / index 0  | Terrain          | N/A     | Loads and animates | Exact RGB pixel match           |
| 40     | V1 / index 1      | Origin Daydream  | N/A     | Loads and animates | Exact RGB pixel match           |
| 48     | V2 / index 2      | Origin Terraform | Off     | Loads and animates | Glyph positioning differs       |
| 1      | V2 / index 2      | Origin Daydream  | On      | Loads and animates | Exact RGB pixel match           |
| 11     | V2 / index 2      | Origin Terraform | On      | Loads and animates | Exact RGB pixel match           |

“Exact match” means the current editor's PNG matched a direct Chromium screenshot of **that same paused editor frame** at 3880 × 5600. It does not mean the editor's virtual timeline is identical to unmodified native playback.

Browser: Chromium 161.0.8219.4. Native reference frames used the original HTML in `sandbox="allow-scripts"` at its 388 × 560 logical viewport, without the application's document rewriting or playback bridge. The harness blocked remote network requests. None of these samples attempted one. All had 1024 artwork cells; fonts needed for the observed glyphs loaded, and no JavaScript errors were observed. An unused font reporting `unloaded` is not a failed font load.

The actual application `artworkDocument` module was imported through the local Vite server for the editor comparison. The harness advanced it thirty 100 ms steps, exported the PNG, and captured the frozen browser compositor at device scale 10 via CDP. Independent native animations were observed for loading/animation only; their separately started screenshots were not subjected to a misleading synchronized-frame equality test.

## Findings

### 1. The live explorer currently uses an altered runtime

`src/render/document.ts` injects `src/render/bridge.js`, constrains the viewport and disables body pointer events. The bridge replaces timers, `requestAnimationFrame`, `performance.now`, `Date.now` and random-number access; it pauses CSS animations and advances a virtual timeline in fixed 60 Hz steps. Playback advances by at most 50 ms per browser callback.

These features support controlled printing and rewind. They are not untouched native playback. V1/V2 source includes pointer-driven drawing behavior; the current wrapper prevents normal pointer interaction with the artwork. The native explorer should have its own isolated rendering path, rather than inheriting print-editor behavior.

### 2. A concrete export discrepancy exists for parcel 48

At the tested 3-second frame, **1.9335% of image pixels** differed by more than 16/255 in at least one RGB channel. Mean maximum RGB-channel difference across the full image was 3.8503/255. The other four samples had zero RGB difference.

Colors, glyph content and the saved drawing pattern matched. The secondary-font yellow glyphs were vertically displaced: one inspected glyph occupied y=773–844 in the export versus y=778–849 in the browser screenshot, at 10× scale. This is a 0.5 logical-pixel shift. Orange primary-font bars aligned.

This points to mixed-font baseline calculation, rather than image resolution or JPEG compression. The exporter combines DOM range bounds with canvas font bounding-box metrics to reconstruct baselines. Preserve this sample as a regression case and verify the baseline calculation across font fallback runs. Browser-composited capture is the reference if reconstruction cannot be made reliable.

The measurement concerns the artwork PNG before product placement. Fourthwall resampling and physical print appearance were not tested.

### 3. Static SVG semantics vary by renderer

The sampled legacy SVG contains **one script and one CSS keyframe definition**. In an image element, JavaScript is disabled but CSS animation can still run. In this check the legacy image changed between screenshots three seconds apart, while all four V1/V2 images stayed unchanged. That produces only part of legacy live behavior, not the native HTML experience.

The sampled V1/V2 SVGs contain neither scripts nor CSS keyframes. V2's verified `tokenSVG` deliberately removes scripts and excludes animation CSS. For antenna-on odd statuses, it uses a special antenna still. That is an intentional alternate representation, not a rendering defect.

A gallery should use an explicit still-generation policy. For example, preserve the contract's static representation for V1/V2, and generate a browser-rendered still for legacy. Record the media method and capture policy so gallery stills are not confused with live-animation frames or print captures.

### 4. Version and cache identity need more than the Version trait

Parcel 40 has top-level metadata `version: "Version 1.0"`, but no `Version` attribute. Its selected Data proxy currently runs a V1.1 implementation. Missing a Version trait does **not** establish that a parcel is legacy, and the metadata version string is not the implementation revision.

At the audited block, renderer addresses resolved to:

| Index | Data address                                 | Current implementation                       |
| ----- | -------------------------------------------- | -------------------------------------------- |
| 0     | `0xA5aFC9fE76a28fB12C60954Ed6e2e5f8ceF64Ff2` | Non-proxy                                    |
| 1     | `0xB51A3bB80d50A3153C1b63B0E38FC200676f5bA5` | `0x5b5aeec4f822e196ccb281c6915084cb7e333144` |
| 2     | `0x8aF860C8F157F4E3B6A54913BFA6Bb96ab2605C2` | `0xeff6c0a4e8ffd74bb53a8ca65c68a30ba85e6c2d` |

The verified main/Data/Beacon sources also use block time, structure decay and antenna broadcast selection. An event-only invalidation strategy can miss time-driven changes. Store block number/hash and source-content hashes, refresh current pointers periodically, and fetch fresh canonical HTML when entering a live view. Old assets can remain immutable under their content hashes.

## Recommended implementation order

1. Give the explorer an unmodified native HTML path with appropriate frame isolation; retain controlled playback in the print editor.
2. Fix and regression-test the parcel 48 export baseline discrepancy. Test additional glyph sets and browser engines before broad fidelity claims.
3. Add a bounded, resumable collection index: metadata for filtering; original HTML/SVG plus high-quality derived stills in R2; lazy-loaded responsive gallery images. Use a queue for regeneration and refresh by state changes plus periodic revalidation. Avoid running thousands of live frames.
4. Broaden the sample matrix to satellite/uplink, other broadcasts, modes, fonts, browser engines and longer timelines before collection-wide validation.

This audit does not establish all-token/all-time correctness, Safari/Firefox fidelity, replay equivalence, satellite compatibility, browser performance at gallery scale, or production print fidelity. No collection backfill is justified by an assumption that Cloudflare compute alone fixes browser CPU usage.

## Reproduce

From the repository root, with `.dev.vars` containing the existing Alchemy key or `ETH_RPC_URL` supplied through the environment:

```sh
bun scripts/fetch-artwork-fidelity.mjs .artwork-audit/fixtures 26710424
bun run dev
```

In another terminal:

```sh
bun scripts/check-artwork-fidelity.mjs
```

The fetcher makes read-only calls and never logs authenticated RPC URLs. Omitting the block argument fetches a finalized block; parcel modes/renderers may then differ from this report. `.artwork-audit/fixtures/manifest.json` records public metadata, renderer addresses and SHA-256 source hashes. `.artwork-audit/results.json` records browser observations and comparison measurements. PNGs are in the same output directory. These generated artifacts are ignored by Git; this report and the two scripts are the persistent audit deliverables.

## Sources

- [Verified main Terraforms contract](https://etherscan.io/address/0x4e1f41613c9084fdb9e34e11fae9412427480e56#code): native routing and time-dependent inputs.
- [Verified V2 TokenURI 2.1 implementation](https://etherscan.io/address/0x14e77bbe02176101dfbfac0c449c52a694d66181#code): HTML/SVG distinction and antenna still.
- [Verified Beacon 2.1 implementation](https://etherscan.io/address/0xef38f0ae6245159f2e20f5e54eae859143563eaf#code): antenna, broadcast and timestamp behavior.
- [Terraforms fanpack](https://github.com/d347h-eth/terraforms-fanpack): useful contract cross-reference and upgrade history. Its documentation identifies itself as AI-generated, so deployed source and live reads were the authority.
- [Fanpack getparcel CLI](https://github.com/d347h-eth/terraforms-fanpack/tree/main/scripts/getparcel): useful tooling, but supports seed/decay/version/status overrides. This audit used the main contract directly to avoid introducing overrides.
- [Fanpack video capture](https://github.com/d347h-eth/terraforms-fanpack/tree/main/scripts/video_capture): browser-composited capture reference; its layout adjustments were not copied into the native reference.
- [SVG image restrictions](https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/SVG_as_an_image): image embedding disables JavaScript.

## Implementation verification — 25 December 2026

The exporter now snapshots computed DOM styles and embedded fonts into an SVG foreignObject, then rasterizes it, rather than estimating glyph baselines with Canvas text metrics. All five samples above now match the Chromium compositor exactly at 3880×5600, including parcel 48: zero differing RGB pixels at editor time 3 seconds. This is a scoped regression result, not an all-parcel/all-browser fidelity claim.

`NativeArtwork` uses a separate isolated document with a restrictive CSP but no playback bridge, timer/random overrides, forced pointer disabling, or editor controls. `ArtworkPlayer` remains the controlled print editor. A browser regression verifies native clocks, randomness and pointer interaction; another compares mixed embedded fonts pixel-for-pixel. The test font fixture is extracted from canonical tokenHTML(48) at the audited block; application licensing does not relicense those fonts.

The remote queue pilot indexed parcels 1, 11, 40, 48 and 1674 at finalized block 26710506 (`0x6415595cf20276333ef36c0130929e6044f9ba7b75f09cbe874d134e5482c6e8`). All five completed in one attempt. R2 originals, metadata, manifests and both PNG sizes were downloaded and SHA-256 checked against their object keys. Browser Run used Chrome 159.0.8154.112. Gallery policy is `canonical-svg-css-frame-zero-v1`: render the contract SVG with scripts disabled and CSS animations paused at zero after fonts load. This intentionally preserves V1/V2's contract-selected stills, including antenna stills, and freezes legacy SVG CSS instead of mistaking it for native live playback.

Generated evidence is under `.artwork-audit/`, excluded from Git and separate from Playwright's disposable `test-results/` directory.

Additional browser check: Playwright WebKit 27.2 exported parcels 1674 and 48 successfully at 3880×5600, but those exports were not pixel-identical to WebKit screenshots. The pre-change Canvas exporter also differed on both samples; the legacy sample's discrepancy was unchanged. Exact Safari print-export parity remains unverified and should be treated as follow-up work. This does not affect the native explorer, which uses the browser's original artwork runtime directly.

## Unified player verification — 26 December 2026

The application now uses one sandboxed `ArtworkPlayer` for parcel viewing and frame capture. Selecting a parcel immediately exposes playback and capture controls. Capture opens the product panel without replacing or navigating the player; returning to exploration retains its paused timeline. The former `NativeArtwork` component has been removed. The uninstrumented document helper remains a test reference only.

The original contract HTML, fonts, and artwork scripts remain the source. Playback is instrumented: the bridge controls clocks/timers/CSS animation, records randomness, and records pointer/mouse/keyboard input for rewind. Artwork pointer interaction is now enabled. Input replay preserves event targets, coordinates, buttons, pressure, modifiers, and keys; physical pointer capture is bypassed only during synthetic replay. CSS animations created by drawing or keyboard actions are also registered with the controlled timeline. New input after rewind replaces the abandoned input history; the recorded random stream remains available so unrelated pointer movement does not change an already explored animation sequence. This is not a claim of identical scheduling to an unmodified browser document or support for arbitrary trusted-event-only behavior.

The five canonical fixtures from block 26710424 were checked again with `scripts/check-artwork-fidelity.mjs`. Parcels 1674 (legacy), 40 (V1), 48 (V2 antenna off), and 1/11 (V2 antenna on) all exported 3880×5600 images with **zero RGB pixel difference** from Chromium screenshots of the same paused displayed frame at three seconds. No JavaScript errors were observed. Results and comparison PNGs are in `.artwork-audit/unified-player/`.

Additional read-only browser checks against the canonical HTML for parcels 40 and 1 exercised keyboard brush selection and pointer drawing. Both changed the artwork, restored the earlier cell content/styles when rewound, and reproduced the drawn cell content/styles when stepped forward, with no JavaScript errors. Generated evidence is in `.artwork-audit/unified-player/interactions.json`. Browser regressions cover interaction replay, dynamically created CSS animations, capturing edited cells, branching input after rewind, and retaining the same player document across capture/product/explore transitions.

These checks establish the sampled export and interaction behavior, not universal native timing equivalence, all-parcel coverage, or Safari/Firefox pixel parity. The prior WebKit export caveat still applies. Gallery assets and the collection index are unchanged by this frontend consolidation.

## Counter removal verification — 28 December 2026

Removed the elapsed-seconds display and its unused styles from the player toolbar. The playback bridge, source document construction, internal timeline, capture timestamps and rewind history are unchanged. Browser tests now inspect the player's existing state messages instead of relying on visible counter text.

Repeated the canonical fixture audit for parcels 1674, 40, 48, 1 and 11 from block 26710424 at **16 seconds of editor time**. Each original inline script and style block was verified to survive document construction unchanged. All five 3880×5600 exports matched Chromium screenshots of their paused displayed frame with **zero RGB pixel difference**, and no JavaScript errors were observed. This covers the rendered colors, glyphs and positions of those captured frames. Evidence is under `.artwork-audit/counter-removal-16s/`; the diagnostic is `.artwork-audit/check-counter-removal.mjs`, adapted from `scripts/check-artwork-fidelity.mjs` to step 160 times and check source preservation. Generated evidence remains ignored by Git.

This does not establish identical real-time scheduling to an untouched native document or all-parcel/all-browser animation fidelity. The player still uses controlled 60 Hz ticks, limits playback advancement to 50 ms per browser callback, and pauses while hidden. The source scripts and CSS supply the visual behavior; a repeated color cycle does not reset the underlying timeline.
