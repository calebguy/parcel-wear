import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { getDesign } from './designs';
import { assertOwnership } from './ethereum';
import {
  customizationSchema,
  fourthwall,
  getPrintProduct,
  mockupGallery,
  selectedRegion,
} from './fourthwall';
import { ONCE, reserveRenderingSlot, uploadArtwork, uploadBlankPreview } from './rendering';
import { COMFORT_COLORS_TEMPLATE_ID } from '../shared/shirt-mockups';
import type { ProductParams } from './product-workflow';

export class PreviewWorkflow extends WorkflowEntrypoint<Env, ProductParams> {
  async run(event: WorkflowEvent<ProductParams>, step: WorkflowStep) {
    const { designId: id, address } = event.payload;
    try {
      const design = await step.do('load-design', () => getDesign(this.env, { id, address }));
      const oppositeRegion = await step.do('check-selection', async () => {
        await assertOwnership(this.env, { address, tokenId: design.token_id });
        const garment = await getPrintProduct(
          this.env,
          design.template_id ?? this.env.FOURTHWALL_TEMPLATE_ID,
        );
        if (garment.id !== design.template_id) throw new Error('The product template changed.');
        const region = selectedRegion(garment, design.region ?? '', design.size);
        if (region.width !== design.width || region.height !== design.height)
          throw new Error('Print dimensions changed.');
        if (
          !garment.colors.find((color) => color.name === design.color)?.sizes.includes(design.size)
        )
          throw new Error('This selection is no longer available.');
        if (garment.id !== COMFORT_COLORS_TEMPLATE_ID) return null;
        const oppositeSide = region.side === 'back' ? 'front' : 'back';
        return garment.regions.find((item) => item.side === oppositeSide)?.id ?? null;
      });
      const imageId = await step.do('upload-artwork', ONCE, () => uploadArtwork(this.env, design));
      await step.do('save-image-reference', async () => {
        await this.env.DB.prepare('UPDATE designs SET image_id=? WHERE id=?')
          .bind(imageId, id)
          .run();
      });
      const blankImageId = oppositeRegion
        ? await step.do('upload-blank-preview', ONCE, () => uploadBlankPreview(this.env))
        : null;
      await reserveRenderingSlot(this.env, step);
      const preview = await step.do('render-preview-once', ONCE, async () => {
        const claimed = await this.env.DB.prepare(
          "UPDATE designs SET status='rendering' WHERE id=? AND status='preview_queued' RETURNING id",
        )
          .bind(id)
          .first();
        if (!claimed) throw new Error('This preview was already attempted.');
        await assertOwnership(this.env, { address, tokenId: design.token_id });
        return customizationSchema.parse(
          await fourthwall(this.env, {
            path: '/customizations',
            body: {
              productTemplateId: design.template_id,
              regions: [
                { region: design.region, imageId, placementStrategy: 'FULL_REGION' },
                ...(oppositeRegion && blankImageId
                  ? [
                      {
                        region: oppositeRegion,
                        imageId: blankImageId,
                        placementStrategy: 'FULL_REGION',
                      },
                    ]
                  : []),
              ],
              colors: [design.color],
              sizes: [design.size],
            },
          }),
        );
      });
      await step.do('save-preview', async () => {
        const mockups = mockupGallery(preview.images, design.color, design.region ?? undefined);
        if (!mockups.length) throw new Error('No mockups were returned.');
        await this.env.DB.prepare(
          "UPDATE designs SET status='preview_ready',customization_id=?,mockup_url=?,mockups_json=?,error=NULL WHERE id=?",
        )
          .bind(preview.customizationId, mockups[0].url, JSON.stringify(mockups), id)
          .run();
      });
      return { designId: id };
    } catch {
      await step.do('record-review-needed', async () => {
        await this.env.DB.prepare(
          "UPDATE designs SET status='review',error=? WHERE id=? AND status IN ('preview_queued','rendering')",
        )
          .bind(
            'We could not finish generating the mockups. Your artwork is saved. Contact the shop with your design number before retrying.',
            id,
          )
          .run();
      });
      return { designId: id, status: 'review' };
    }
  }
}
