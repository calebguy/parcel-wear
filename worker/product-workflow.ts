import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { assertOwnership } from './ethereum';
import { getDesign } from './designs';
import {
  fourthwall,
  getGarment,
  uploadSchema,
  registeredImageSchema,
  createdProductSchema,
  designProductBody,
  checkoutForVariant,
  validMockup,
} from './fourthwall';
import { takeRateSlot } from './http';

export type ProductParams = { designId: string; address: string };
const ONCE = { retries: { limit: 0, delay: '1 second' }, timeout: '2 minutes' } as const;

export class ProductWorkflow extends WorkflowEntrypoint<Env, ProductParams> {
  async run(event: WorkflowEvent<ProductParams>, step: WorkflowStep) {
    const { designId: id, address } = event.payload;
    try {
      const design = await step.do('load-design', () => getDesign(this.env, { id, address }));
      await step.do('check-ownership', () =>
        assertOwnership(this.env, { address, tokenId: design.token_id }),
      );
      const garment = await step.do('load-shirt', () => getGarment(this.env));
      const imageId = await step.do('upload-artwork', ONCE, async () => {
        const file = await this.env.ARTWORK.get(design.artwork_key);
        if (!file) throw new Error('Saved artwork is missing.');
        const upload = uploadSchema.parse(
          await fourthwall(this.env, {
            path: '/media/upload-url',
            body: {
              fileName: `terraform-${design.token_id}-${id}.png`,
              contentType: 'image/png',
              size: file.size,
            },
          }),
        );
        const uploadUrl = new URL(upload.uploadUrl);
        if (uploadUrl.protocol !== 'https:' || uploadUrl.hostname !== 'storage.googleapis.com')
          throw new Error('Unexpected media upload host.');
        const response = await fetch(uploadUrl, {
          method: 'PUT',
          body: file.body,
          signal: AbortSignal.timeout(60_000),
          headers: { 'content-type': 'image/png', 'x-goog-content-length-range': `0,${file.size}` },
        });
        if (!response.ok) throw new Error('Artwork upload was not accepted.');
        return registeredImageSchema.parse(
          await fourthwall(this.env, {
            path: '/media/images',
            body: {
              fileUrl: upload.fileUrl,
              width: design.width,
              height: design.height,
            },
          }),
        ).id;
      });
      for (let attempt = 0; attempt < 60; attempt++) {
        const available = await step.do(`reserve-slot-${attempt}`, () =>
          takeRateSlot(this.env.DB, { key: 'fourthwall-products', limit: 4, seconds: 60 }),
        );
        if (available) break;
        if (attempt === 59) throw new Error('Product creation is busy.');
        await step.sleep(`wait-for-slot-${attempt}`, '1 minute');
      }
      const product = await step.do('create-product-once', ONCE, async () => {
        const claimed = await this.env.DB.prepare(
          "UPDATE designs SET status='creating' WHERE id=? AND status='queued' RETURNING id",
        )
          .bind(id)
          .first();
        if (!claimed)
          throw new Error(
            'Product creation was already attempted. Review the store before retrying.',
          );
        await assertOwnership(this.env, { address, tokenId: design.token_id });
        const profit = Number(this.env.FOURTHWALL_PROFIT_USD);
        if (!Number.isFinite(profit) || profit < 0 || profit > 1000)
          throw new Error('Invalid store pricing.');
        const result = createdProductSchema.parse(
          await fourthwall(this.env, {
            path: '/products',
            body: designProductBody({
              garment,
              imageId,
              tokenId: design.token_id,
              designId: id,
              color: design.color,
              size: design.size,
              profit,
            }),
          }),
        );
        await this.env.DB.prepare('UPDATE designs SET product_id=?,mockup_url=? WHERE id=?')
          .bind(result.productId, validMockup(result.images), id)
          .run();
        return result;
      });
      await step.do('prepare-checkout', async () => {
        if (!validMockup(product.images)) throw new Error('No production mockup was returned.');
        const details = await fourthwall(this.env, {
          path: `/products/${encodeURIComponent(product.productId)}`,
        });
        const checkout = checkoutForVariant(details, {
          color: design.color,
          size: design.size,
          domain: this.env.FOURTHWALL_CHECKOUT_DOMAIN,
        });
        await this.env.DB.prepare(
          "UPDATE designs SET status='ready',checkout_url=?,error=NULL WHERE id=?",
        )
          .bind(checkout, id)
          .run();
      });
      return { designId: id, productId: product.productId };
    } catch {
      await step.do('record-review-needed', async () => {
        await this.env.DB.prepare("UPDATE designs SET status='review',error=? WHERE id=?")
          .bind(
            'We could not finish preparing this shirt. Your artwork is saved. Contact the shop with your design number before trying again.',
            id,
          )
          .run();
      });
      return { designId: id, status: 'review' };
    }
  }
}
