import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { getDesign } from './designs';
import { assertOwnership } from './ethereum';
import { customizationSchema, getPrintProduct, mockupGallery, selectedRegion } from './fourthwall';
import { uploadArtwork, uploadBlankPreview } from './rendering';
import {
  FourthwallScheduler,
  recordJobFailure,
  QUEUE_WAIT_MS,
  type CommerceJob,
} from './fourthwall-scheduler';
import { COMFORT_COLORS_TEMPLATE_ID } from '../shared/shirt-mockups';
import type { ProductParams } from './product-workflow';

export class PreviewWorkflow extends WorkflowEntrypoint<Env, ProductParams> {
  async run(event: WorkflowEvent<ProductParams>, step: WorkflowStep) {
    const { designId: id, address } = event.payload;
    const design = await step.do('load-design', () => getDesign(this.env, { id, address }));
    const job: CommerceJob = await step.do('initialize-job', async () => {
      const runId = event.payload.runId ?? design.workflow_id ?? id;
      const deadline = design.queue_deadline ?? Date.now() + QUEUE_WAIT_MS;
      await this.env.DB.prepare(
        'UPDATE designs SET workflow_id=?,queue_deadline=? WHERE id=? AND workflow_id IS NULL',
      )
        .bind(runId, deadline, id)
        .run();
      return { designId: id, runId, deadline, phase: 'preview' as const };
    });
    const scheduler = new FourthwallScheduler(this.env, step, job);
    try {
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
      const imageId = await uploadArtwork(this.env, scheduler, design);
      await step.do('save-image-reference', async () => {
        await this.env.DB.prepare('UPDATE designs SET image_id=? WHERE id=?')
          .bind(imageId, id)
          .run();
      });
      const blankImageId = oppositeRegion ? await uploadBlankPreview(this.env, scheduler) : null;
      const preview = customizationSchema.parse(
        await scheduler.request('render-preview', {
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
          beforeSend: async () => {
            await assertOwnership(this.env, { address, tokenId: design.token_id });
            const claimed = await this.env.DB.prepare(
              "UPDATE designs SET status='rendering',queue_reason=NULL WHERE id=? AND workflow_id=? AND status='preview_queued' RETURNING id",
            )
              .bind(id, job.runId)
              .first();
            if (!claimed) throw new Error('This preview was already attempted.');
          },
        }),
      );
      await step.do('save-preview', async () => {
        const mockups = mockupGallery(preview.images, design.color, design.region ?? undefined);
        if (!mockups.length) throw new Error('No mockups were returned.');
        await this.env.DB.prepare(
          "UPDATE designs SET status='preview_ready',customization_id=?,mockup_url=?,mockups_json=?,error=NULL,queue_deadline=NULL,queue_reason=NULL WHERE id=?",
        )
          .bind(preview.customizationId, mockups[0].url, JSON.stringify(mockups), id)
          .run();
      });
      return { designId: id };
    } catch (error) {
      await step.do('record-job-failure', () => recordJobFailure(this.env, job, error));
      return { designId: id, status: (await getDesign(this.env, { id, address })).status };
    }
  }
}
