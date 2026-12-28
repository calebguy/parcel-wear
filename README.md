# Parcel Wear

Capture a moment from a Terraform and turn it into a shirt or poster.

[Live site](https://parcelwear.com) · [Contributing](CONTRIBUTING.md) · [Architecture](docs/architecture.md)

![{parcel, wear} in off-white Lunchtype lettering on a dark background](public/og-image-v2.png)

Explore the gallery, play the contract-sourced artwork, and capture the frame you want to print. Anyone can purchase; no wallet, NFT ownership, contract write, or gas payment is required. This is an independent project, not an official Mathcastles product.

Built with React, TypeScript, Vite, and Bun; hosted on Cloudflare Workers with D1, R2, and Workflows. Fourthwall handles checkout and fulfillment.

## Try it locally

Install **Node.js 22.18+** and **Bun 1.3+** (CI uses Node 22 and Bun 1.3.14), then:

```sh
git clone https://github.com/calebguy/parcel-wear.git
cd parcel-wear
bun install --frozen-lockfile
bun run dev:demo
```

Open **http://127.0.0.1:5175**. No account, API keys, Cloudflare login, or configuration edits are needed.

The demo seeds 144 synthetic sample parcels and uses the real gallery, animation player, capture/export pipeline, and shirt/poster controls. Sample artwork is original development-fixture content, not onchain Terraforms. Checkout and wallet sign-in are unavailable. This is an explicit local mode, never a fallback for failed live services.

Already developing against live services? **`bun run dev` is unchanged** and serves http://127.0.0.1:5174 using your existing configuration. See [development modes and setup](docs/development.md).

## Contribute

Start with [CONTRIBUTING.md](CONTRIBUTING.md). Documentation fixes, reproducible bug reports, accessibility improvements, responsive UI fixes, and focused tests are welcome. Open an issue before larger product, renderer, or checkout changes.

Install browser test dependencies once, then run the checks:

```sh
bunx playwright install chromium webkit
bun run check
```

On Linux, use `bunx playwright install --with-deps chromium webkit` to install system dependencies too. Browser checks start isolated local servers; commerce responses are mocked. No live products or orders are created.

## Find your way around

| Location   | Purpose                                                        |
| ---------- | -------------------------------------------------------------- |
| `src/`     | Gallery, player, print panel, and browser capture/export       |
| `worker/`  | API, sessions, uploaded designs, and checkout workflows        |
| `shared/`  | Types, product geometry, and validation shared across runtimes |
| `indexer/` | Separate Worker that builds the searchable artwork index       |
| `demo/`    | Local synthetic artwork, catalog fixtures, and seed command    |
| `tests/`   | Unit, browser, rendering, and demo checks                      |

## Documentation

- [Development](docs/development.md): demo/live modes, commands, prerequisites, and troubleshooting.
- [Architecture](docs/architecture.md): request flow, storage, and boundaries between services.
- [Contribution guide](CONTRIBUTING.md): choosing work, testing, and submitting a PR.
- [Product and capture reference](docs/print-studio.md): print geometry, playback, product options, and service configuration.
- [PR previews](docs/previews.md): native Cloudflare review deployments, isolation, and contributor review.
- [Operations](docs/operations.md): deployment, secrets, indexing, and recovery of uncertain checkout jobs.
- [Artwork fidelity audit](docs/artwork-fidelity-audit.md): rendering validation and limitations.
- [Research](docs/research.md): source material and artwork terms; historical notes, not a current service contract.

## License and attribution

Original application code and synthetic demo fixtures are [MIT licensed](LICENSE). Terraforms artwork, Fourthwall product photos, dependencies, and trademarks retain their own terms; the application license does not grant rights to those assets. The interface uses self-hosted [Lunchtype](public/fonts/lunchtype/README.md) under its included SIL Open Font License. Native artwork keeps its original embedded typography.
