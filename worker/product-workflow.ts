import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { assertOwnership } from './ethereum';
import { getDesign } from './designs';
import {
  fourthwall,
  getPrintProduct,
  createdProductSchema,
  designProductBody,
  checkoutForVariant,
  validMockup,
  mockupGallery,
  productMockups,
  selectedRegion,
} from './fourthwall';
import { ONCE, uploadArtwork, reserveRenderingSlot } from './rendering';

export type ProductParams = { designId: string; address: string };

export class ProductWorkflow extends WorkflowEntrypoint<Env, ProductParams> {
  async run(event: WorkflowEvent<ProductParams>, step: WorkflowStep) {
    const { designId: id, address } = event.payload;
    try {
      const design = await step.do('load-design', () => getDesign(this.env, { id, address }));
      await step.do('check-ownership', () =>
        assertOwnership(this.env, { address, tokenId: design.token_id }),
      );
      const garment = await step.do('load-shirt', async () => {
        const current = await getPrintProduct(
          this.env,
          design.template_id ?? this.env.FOURTHWALL_TEMPLATE_ID,
        );
        if (design.template_id && current.id !== design.template_id)
          throw new Error('The product template changed.');
        if (
          !current.colors.find((color) => color.name === design.color)?.sizes.includes(design.size)
        )
          throw new Error('This selection is no longer available.');
        const region = selectedRegion(current, design.region ?? current.region, design.size);
        if (region.width !== design.width || region.height !== design.height)
          throw new Error('The print dimensions changed.');
        return { ...current, region: region.id, width: region.width, height: region.height };
      });
      const imageId = await step.do('upload-artwork', ONCE, async () => {
        return uploadArtwork(this.env, design);
      });
      await reserveRenderingSlot(this.env, step);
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
        await this.env.DB.prepare(
          'UPDATE designs SET product_id=?,mockup_url=?,mockups_json=? WHERE id=?',
        )
          .bind(
            result.productId,
            validMockup(result.images),
            JSON.stringify(mockupGallery(result.images, design.color)),
            id,
          )
          .run();
        return result;
      });
      await step.do('prepare-checkout', async () => {
        const details = await fourthwall(this.env, {
          path: `/products/${encodeURIComponent(product.productId)}`,
        });
        const gallery = productMockups(details, { color: design.color, size: design.size });
        const mockups = mockupGallery(
          [...product.images, ...gallery],
          design.color,
          design.region ?? undefined,
        );
        if (!mockups.length) throw new Error('No production mockup was returned.');
        const checkout = checkoutForVariant(details, {
          color: design.color,
          size: design.size,
          domain: this.env.FOURTHWALL_CHECKOUT_DOMAIN,
        });
        await this.env.DB.prepare(
          "UPDATE designs SET status='ready',checkout_url=?,mockup_url=?,mockups_json=?,error=NULL WHERE id=?",
        )
          .bind(checkout, mockups[0].url, JSON.stringify(mockups), id)
          .run();
      });
      return { designId: id, productId: product.productId };
    } catch {
      await step.do('record-review-needed', async () => {
        await this.env.DB.prepare(
          "UPDATE designs SET status='review',error=? WHERE id=? AND status IN ('queued','creating')",
        )
          .bind(
            'We could not finish preparing this product. Your artwork is saved. Contact the shop with your design number before trying again.',
            id,
          )
          .run();
      });
      return { designId: id, status: 'review' };
    }
  }
}
