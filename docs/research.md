# Terraforms shirt generator — research

Researched December 23, 2026. Research and proposed architecture only; no changes to shirt-everyday.

## What the artwork is

Terraforms by Mathcastles is a collection of software-generated parcels in a shared, twenty-level structure called the Hypercastle. Each parcel is represented by a 32×32 grid of characters. That does not mean its displayed image is square: the original renderer uses a 388×560 viewBox, with its own font metrics and margins.

Zone controls the palette; Biome determines the character vocabulary; Chroma controls color cycling. Level and X/Y locate a parcel within the larger structure. The `???` resource value affects character animation in the original script. These properties are useful design inputs, not a sufficient specification for recreating the artwork from scratch.

Terrain is the generated state. Daydream permits drawing; Terraform stores an owner-created drawing. Origin Daydream and Origin Terraform are additional statuses. Entering Daydream changes on-chain state and the original contract does not provide a return to Terrain. A shirt generator can read/render/capture without making this change or sending any transaction.

The January 2023 introduction is helpful orientation but predates later renderers. Do not treat its marketplace statistics or description of the original implementation as current specifications for every token.

Sources:

- https://medium.com/@KirkW35/an-introduction-to-terraforms-by-mathcastles-74eb34d90386
- https://github.com/d347h-eth/terraforms-fanpack/blob/main/src/Terraforms.sol
- https://github.com/d347h-eth/terraforms-fanpack/blob/main/src/TerraformsSVG.sol

## Source retrieval and export

Collection contract: Ethereum mainnet `0x4e1f41613c9084fdb9e34e11fae9412427480e56`.

The source mirror exposes `tokenHTML(tokenId)`, `tokenSVG(tokenId)`, `tokenURI(tokenId)`, `tokenCharacters(tokenId)`, `tokenTerrainValues(tokenId)`, `tokenHeightmapIndices(tokenId)`, and `tokenSupplementalData(tokenId)`. In particular, the main-contract terrain method is named `tokenTerrainValues`, while the downstream interface uses `tokenTerrain`. Calls route through the token's selected URI/renderer implementation.

Use main-contract reads for the actual token state. Community CLI overrides for renderer, seed, decay, status, and canvas are useful for experiments but should not silently replace actual state. Cached metadata is useful for browsing, not as authoritative current ownership, state, or renderer information.

The original SVG embeds MathcastlesRemix font data and uses `foreignObject` with HTML/CSS grid. Animation combines CSS color changes with JavaScript character updates. Some original modes use `Math.random`, so token ID plus elapsed time alone is not a universal recipe for reproducing the exact captured frame. The later animation script also includes additional time and antenna inputs. A mirror of the v2.1 URI implementation returns a static SVG through `tokenSVG`, while `tokenHTML` includes animation: method names alone do not establish equivalent behavior across versions.

Recommended export approach:

1. Fetch the current token's HTML and metadata at a recorded block.
2. Render it in an isolated browser document with its embedded fonts loaded.
3. Let the user choose a moment; freeze both JavaScript-driven glyph state and computed CSS presentation.
4. Save the frozen result and source alongside the final print image. Record token ID, block, renderer, capture settings, dimensions, background choice, and placement.
5. Render a PNG at the actual printer's required dimensions. Preserve the artwork's aspect ratio by default. A transparent-background derivative should be an explicit option, since background color contributes to the composition.

SVG download is not automatically a portable vector production file. A true vector export needs a separately verified path that resolves fonts/layout and freezes animation, potentially converting glyphs to outlines.

Useful community implementations:

- Parcel fetch CLI: https://github.com/d347h-eth/terraforms-fanpack/tree/main/scripts/getparcel
- Capture pipeline: https://github.com/d347h-eth/terraforms-fanpack/tree/main/scripts/video_capture
- Original script: https://github.com/d347h-eth/terraforms-fanpack/blob/main/artifacts/animation-v0.js
- Later script: https://github.com/d347h-eth/terraforms-fanpack/blob/main/artifacts/animation-v2.js
- v2.1 URI source: https://github.com/d347h-eth/terraforms-fanpack/blob/main/src/TerraformsTokenURI_v2_1.sol
- Metadata snapshots: https://github.com/uronsol/terraforms-full-metadata
- Alternative spatial visualizations: https://github.com/ThousandAnt/HypercastleExplorers

Provenance limitation: the fanpack is explicitly unofficial, and its generated explanatory docs were not treated as authoritative. I inspected source files and scripts directly, but did not verify the mirrored source against deployed bytecode or execute live token reads in this research pass.

## Artwork rights

The original contract source includes a specific Mathcastles artwork license, separate from the MIT code header and SIL Open Font License text. It grants owners commercial use of their own token's art and physical/virtual derivatives, subject to its terms. It prohibits transferring those rights and commercializing art from tokens one does not own. It distinguishes continuing derivative rights from rights to the underlying art after sale. Special limits apply to defined commercial enterprises.

This supports researching an owner-oriented generator; it does not establish unrestricted rights to sell any token's artwork. Some third-party articles describe Terraforms as CC0, which conflicts with the license text reviewed. The contract also directs readers to Mathcastles for updates; no current replacement license was verified. Resolve current terms and the fulfillment/operator arrangement before launching a commercial service. Ownership checks are an implementation aid, not a substitute for applicable permission.

License source: final section of https://github.com/d347h-eth/terraforms-fanpack/blob/main/src/Terraforms.sol

## Relationship to shirt-everyday

Read `site/AGENTS.md`, `site/README.md`, `site/package.json`, and `agents/project-context.md`. The latter contains older names and checkout details that conflict with the more recent site documentation; prefer current site configuration when building.

The existing site is a minimal 30shirts.cc storefront using Bun, React 19, React Router 8, TypeScript, Vite, Cloudflare Workers, plain CSS, and Fourthwall catalog/cart/hosted checkout. Its product-first layout and front/back shirt viewer are appropriate starting points. Existing date-based catalog sorting would need token/design identifiers for a separate Terraform catalog.

The new work is the token-to-print generator and garment composition UI. Existing storefront documentation does not demonstrate a customer-specific print upload/order workflow. Fourthwall product creation and individualized fulfillment need a separate capability check; working Storefront API checkout alone does not prove support for arbitrary generated artwork on each order.

## Suggested first version

Enter token ID or OpenSea link → load native animation → choose/freeze frame → choose garment/background and placement → preview front/back → export print PNG plus saved design recipe.

Start with full-parcel prints. Add cropped glyph fields, isolated motifs, sleeve repeats, and optional token/level/coordinate labels as deliberate derivative treatments later. Keep source-derived renders distinguishable from palette swaps or other local reinterpretations. Prototype on #1679, #4795, and #1674, then cover additional modes and renderer versions.

The first proof should demonstrate sharp embedded glyphs, correct colors, matching preview/export, and a repeatable saved design. Commerce integration follows the verified rendering/export path.

## Fourthwall API feasibility — follow-up

Current official documentation supports the proposed generator through per-design product creation. This resolves the earlier open capability question at the documentation level; authenticated end-to-end testing remains outstanding.

User's intended flow: connect wallet, enumerate owned Terraforms, select a parcel, play its animation, choose a frame, and order a shirt displaying that frame.

Documented integration:

- `GET /open-api/v1.0/product-templates` and template details expose colors, sizes, print-region dimensions, and `supportsBackendRendering`. Select a compatible template/region and check minimum order requirements.
- `POST /open-api/v1.0/media/upload-url`, upload image bytes, then `POST /open-api/v1.0/media/images` registers artwork and returns its image ID.
- `POST /open-api/v1.0/customizations` optionally generates mockups before a product exists. It accepts a template, regions with registered image IDs, colors, and sizes. Iteration creates a new customization rather than updating an existing one.
- `POST /open-api/v1.0/products` can create a design product directly, or create a product from a customization ID. Products support a profit margin and default to hidden with `publishOnCreate: false`.
- Complete purchase through Fourthwall's normal product/variant checkout. This is product-specific artwork prepared before checkout, not arbitrary artwork attached to a cart line or order.

Practical constraints:

- Product and customization creation use the same heavy rate-limit bucket in the published OpenAPI spec: five requests per minute per shop. Keep animation scrubbing/local previews independent of Fourthwall and invoke it only for a confirmed design.
- Region placement supports AUTO, FILL_ALL, FULL_REGION, and PLACEMENT_ID. No arbitrary x/y/scale fields appear in the inspected region schema. Precise composition would need to be baked into a correctly sized image and verified against the selected template's placement behavior.
- Hidden means unlisted but purchasable by anyone with the link. It is not wallet-restricted checkout. Private means customer purchases are unavailable; the public state-update API exposes PUBLIC/HIDDEN, not PRIVATE.
- Hidden products count toward the shop's product limit; archived ones do not. Create products late in the flow, retain order/design mappings, and plan cleanup without interrupting checkout or fulfillment.
- Platform API credentials must remain server-side; the existing Storefront token is not sufficient for product creation.
- Product creation is documented under a Beta navigation section. Validate account access, supported garment, exact placement, rendering latency, and hidden-product checkout in a small integration proof before treating production readiness as established.

Sources checked December 23, 2026:

- https://docs.fourthwall.com/guides/create-design-products
- https://docs.fourthwall.com/api-reference/platform/products/create-product
- https://docs.fourthwall.com/api-reference/platform/customization/create-customization
- https://docs.fourthwall.com/api-reference/platform/product-templates/get-product-template
- https://docs.fourthwall.com/open-api-docs/open-api.json
- https://docs.fourthwall.com/guides/rate-limiting
- https://help.fourthwall.com/create-and-sell-products/how-to-guides/hide-archive-and-restore-products
- https://help.fourthwall.com/create-and-sell-products/how-to-guides/offer-personalized-products
- https://docs.fourthwall.com/shop-apis/cart-checkout-endpoint

## Implementation verification — December 23, 2026

The new repository adds live validation beyond the earlier research pass. Mainnet `tokenHTML` and `ownerOf` reads were exercised. `balanceOf` and `tokenOfOwnerByIndex` were verified against #1674's holder, so basic wallet enumeration needs no indexer. The verified Etherscan ABI exposes these enumeration functions. The renderer-index mapping is not a callable public getter; the app records native HTML and pinned block instead of claiming a renderer version.

The live Fourthwall catalog showed available regions named `front_large`, with a legacy `front` marked unavailable. The parser uses the available region's actual ID/dimensions and excludes embroidery-only fronts. Catalog pagination is `/product-templates/page/{page}` (1-indexed), not a limit query parameter.

Deployed-contract reference: https://etherscan.io/address/0x4E1f41613c9084FdB9E34E11fAE9412427480e56#code

## Wallet listing implementation update

At the owner’s request, wallet listings now use Alchemy’s NFT API exclusively. The earlier onchain enumeration implementation and its ABI methods have been removed. `ALCHEMY_API_KEY` is required for the gallery. Native artwork reads and fresh ownership verification still use the contract.
