# Contributing

Use the [README setup](README.md#run-locally), then create a branch for your change. Small fixes are welcome; open an [issue](https://github.com/calebguy/parcel-wear/issues) before larger features, dependency changes, or renderer/checkout changes.

## Development

| Command                  | URL                   | Mode                                      |
| ------------------------ | --------------------- | ----------------------------------------- |
| `bun run dev:demo`       | http://127.0.0.1:5175 | Synthetic artwork; no credentials         |
| `bun run dev`            | http://127.0.0.1:5174 | Live services; maintainer access required |
| `bun run dev:pr-preview` | http://127.0.0.1:5177 | Read-only live data; no credentials       |

Live development uses an authenticated Wrangler session for the configured remote gallery resources. Copy `.dev.vars.example` to `.dev.vars` only on first setup and supply an Alchemy Ethereum Mainnet key with NFT and Node API access. Commerce storage stays local. Fourthwall credentials are optional for browsing and capture; see [operations](docs/operations.md#configuration).

Demo storage is isolated in `.wrangler/demo-state`. To reset it, stop the demo, remove only that directory, and restart. Use `127.0.0.1` if `localhost` opens a different project; stop any process occupying the intended port.

## Checks

```sh
bunx playwright install chromium webkit
bun run check
```

On Linux, add `--with-deps` to browser installation. `check` runs lint, unit tests, type checking/build, Chromium tests, and demo integration tests. Browser tests use an isolated local server on port 5176 and mocked commerce; no live orders are created. Failure traces are saved in `test-results/`.

For Safari/touch changes, also run:

```sh
bun run test:e2e --browser=webkit --grep 'touch search|capture reveals only|shirt color menu fits'
bun run test:demo --browser=webkit
```

Some rendering tests require Chromium CDP, so the whole suite cannot run under WebKit. WebKit tests do not replace checking a physical iPhone.

## Pull requests

- Keep changes focused and follow existing styles. Use the committed Bun lockfile and preserve the pinned Cloudflare Vite plugin.
- Test meaningful behavior changes. For UI work, check narrow screens, keyboard access, and reduced motion.
- Explain the problem, resulting behavior, and validation. Include screenshots for visible changes and note migrations or limitations.
- Preserve third-party notices. Never commit credentials, private checkout URLs, generated output, or local storage.

Read [AGENTS.md](AGENTS.md) for implementation constraints and [architecture](docs/architecture.md) for the code map. Deployment and paid orders are not routine verification.

GitHub CI runs without service secrets. Cloudflare separately creates read-only previews for connected-repository branches. Maintainers review outside contributions before preparing hosted previews; a deployed preview does not mean CI passed. See [preview setup](docs/operations.md#pr-previews).

Use private vulnerability reporting, when available, for sensitive security reports rather than public issues.
