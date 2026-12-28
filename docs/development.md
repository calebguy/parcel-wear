# Development

## Prerequisites

Use Node.js 22.18+ and Bun 1.3+. CI uses Node 22 and the Bun 1.3.14 version declared in `package.json`. Run commands from the repository root. Install dependencies with `bun install --frozen-lockfile`.

## Choose a mode

| Command            | Address                 | Data and credentials                                                                   |
| ------------------ | ----------------------- | -------------------------------------------------------------------------------------- |
| `bun run dev:demo` | `http://127.0.0.1:5175` | Synthetic fixtures, isolated local D1, no credentials                                  |
| `bun run dev`      | `http://127.0.0.1:5174` | Existing live gallery bindings, your Cloudflare login and Alchemy key                  |
| `bun run dev:test` | `http://127.0.0.1:5176` | Production API code with isolated local D1/R2/Workflows; browser tests supply fixtures |

Use the numeric `127.0.0.1` addresses. Another project can occupy the IPv6 `localhost` address on the same port. Demo and test modes use strict ports and fail clearly when their port is occupied.

## Contributor demo

```sh
bun install --frozen-lockfile
bun run dev:demo
```

No `.dev.vars` file or Wrangler login is needed. Startup applies the real index schema and seeds 144 deterministic sample parcels into `.wrangler/demo-state`. Re-running it is safe and refreshes the fixture rows. Run `bun run demo:seed` independently after changing fixtures.

The gallery uses the shared index-query code for search, facets, and pagination. Each sample has a self-contained animated 32×32 glyph grid compatible with the normal sandbox and capture exporter. Demo IDs are 1–144 and have no relationship to real Terraforms with those IDs. Shirt colors/sizes and poster sizes are fixed development fixtures, not live availability or prices.

You can browse, filter, zoom, play/pause, step, capture, change product options, and download the captured PNG. The server rejects write requests: checkout, uploads, and wallet authentication cannot contact live services. Use the mocked browser suite to work on checkout behavior.

Demo configuration lives in `demo/wrangler.jsonc`, with no account ID or remote resources. Vite selects it only for `--mode demo` and disables remote bindings. Generated SVG thumbnails come from the same synthetic fixture definitions; R2 is unnecessary in this mode. The production Worker and deployment configuration do not import the demo handler.

To reset demo storage, stop its server, remove **only** `.wrangler/demo-state`, and rerun `bun run dev:demo`. Keep the rest of `.wrangler` intact if you use other modes.

## Live-service development

The existing maintainer workflow is unchanged:

```sh
cp .dev.vars.example .dev.vars   # first setup only; do not overwrite existing credentials
# Fill in ALCHEMY_API_KEY in .dev.vars using your editor.
bun run dev
```

The Alchemy app needs Ethereum Mainnet **NFT API** and **Node API** access. It supplies NFT metadata and the original `tokenHTML` contract reads. No public-RPC fallback is used. Fourthwall credentials are optional for browsing/capture; configuring ordering requires your own Platform API credentials and store. See [product configuration](print-studio.md#configure-a-fourthwall-store).

`wrangler.jsonc` retains the maintainer's account/resource identifiers. `PARCEL_INDEX` and `PARCEL_MEDIA` use remote bindings, so this command requires an authenticated Wrangler session authorized for that account. Commerce `DB` and `ARTWORK` remain local. Contributors without that access should use demo mode; contributors integrating their own account should follow [operations](operations.md) with their own resources. Do not replace the shared production IDs in an unrelated PR.

Never put credentials in `VITE_` variables, commits, screenshots, or issue reports. `.dev.vars` is ignored and is not deployed. Demo/test configurations live in separate directories, so they do not read the root `.dev.vars` file.

## Checks

```sh
bunx playwright install chromium webkit
bun run check
```

Linux may need `bunx playwright install --with-deps chromium webkit` first. `bun run check` runs:

| Command                    | What it verifies                                              |
| -------------------------- | ------------------------------------------------------------- |
| `bun run lint`             | Source, fixture, and test linting                             |
| `bun run test`             | Unit tests, including SQLite-backed API rules                 |
| `bun run build`            | Generated Worker types, TypeScript, and production build      |
| `bun run test:e2e`         | Chromium UI/rendering tests and private design access         |
| `bun run build:pr-preview` | Preview Worker types and hosted preview bundle                |
| `bun run test:demo`        | Unmocked demo API/UI, capture/download, and disabled commerce |

For Safari-related changes, also run:

```sh
bun run test:e2e --browser=webkit --grep 'touch search|capture reveals only|shirt color menu fits'
bun run test:demo --browser=webkit
```

Playwright's WebKit is a useful regression check; it is not a physical iPhone test. Pixel-fidelity tests and the drawer touch-drag test use Chromium CDP calls, so do not select WebKit for the entire suite.

Playwright starts and stops its own servers when needed. Local runs can reuse a matching server on the configured port; CI always starts a fresh one. Test resources use `.wrangler/test-state` and `tests/local/wrangler.jsonc`, with no remote bindings or production secrets. No tests create live products or pay for orders. Files under `test-results/` contain failure traces; open one with `bunx playwright show-trace path/to/trace.zip`.

Generated Worker declarations, local databases, build output, browser artifacts, and credentials are ignored. Use `bun run format` for Prettier formatting; keep formatting changes focused on touched files.

## Troubleshooting

- **A different site appears:** use `127.0.0.1`, not `localhost`, and check the mode's port above.
- **Port in use:** stop the server using that mode's port, or close a previous test run. Demo/test servers do not silently move to another port.
- **Empty demo gallery:** run `bun run demo:seed` and restart demo. Do not change live gallery bindings.
- **Cloudflare login prompt during setup:** confirm you ran `dev:demo`, not `dev`. Demo should not need an account.
- **Browser executable missing:** install the Playwright browsers with the command above.
- **Live artwork fails without an API key:** this is expected in live mode. Use demo or configure your own Alchemy app.
- **Types missing after a fresh clone:** `bun run build` generates the Worker declarations before type-checking.

## Deployment

Deployment is separate from contribution checks. `bun run deploy` migrates remote commerce data and deploys the live Worker. Do not run it to verify a contribution. Only maintainers with the intended account access should follow the [operations guide](operations.md).
