# Parcel Wear

Capture a frame from a Terraform and print it on a shirt or poster. No wallet is required.

[Live site](https://parcelwear.com) · [Contributing](CONTRIBUTING.md)

![Parcel Wear](public/og-image-v2.png)

## Run locally

Requires Node.js 22.18+ and Bun 1.3+.

```sh
git clone https://github.com/calebguy/parcel-wear.git
cd parcel-wear
bun install --frozen-lockfile
bun run dev:demo
```

Open http://127.0.0.1:5175. The demo uses synthetic artwork and needs no accounts or keys. Checkout and sign-in are disabled.

Built with React, TypeScript, and Cloudflare Workers. Fourthwall handles checkout and fulfillment. See [architecture](docs/architecture.md) for the code map and [operations](docs/operations.md) for deployment.

## License

Original code and demo fixtures are [MIT licensed](LICENSE). Terraforms artwork, product photos, fonts, and trademarks retain their own terms; the code license grants no rights to those assets. [Lunchtype attribution and license](public/fonts/lunchtype/README.md).

This is an independent project, not an official Mathcastles product.
