import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { assertOwnership } from './ethereum';
import { getDesign } from './designs';
import {
  getPrintProduct,
  createdProductSchema,
  designProductBody,
  checkoutForVariant,
  validMockup,
  mockupGallery,
  productMockups,
  selectedRegion,
} from './fourthwall';
import { uploadArtwork } from './rendering';
import {
  FourthwallScheduler,
  recordJobFailure,
  QUEUE_WAIT_MS,
  type CommerceJob,
} from './fourthwall-scheduler';

const CHECKOUT_COMPLETION_MS = 2 * 60_000;

export type ProductParams = { designId: string; address: string; runId?: string };

export class ProductWorkflow extends WorkflowEntrypoint<Env, ProductParams> {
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
      return { designId: id, runId, deadline, phase: 'checkout' as const };
    });
    const scheduler = new FourthwallScheduler(this.env, step, job);
    try {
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
      const imageId = await uploadArtwork(this.env, scheduler, design);
      const profit = Number(this.env.FOURTHWALL_PROFIT_USD);
      if (!Number.isFinite(profit) || profit < 0 || profit > 1000)
        throw new Error('Invalid store pricing.');
      const product = createdProductSchema.parse(
        await scheduler.request('create-product', {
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
          beforeSend: async () => {
            await assertOwnership(this.env, { address, tokenId: design.token_id });
            const claimed = await this.env.DB.prepare(
              "UPDATE designs SET status='creating',queue_reason=NULL WHERE id=? AND workflow_id=? AND status='queued' RETURNING id",
            )
              .bind(id, job.runId)
              .first();
            if (!claimed)
              throw new Error(
                'Product creation was already attempted. Review the store before retrying.',
              );
          },
        }),
      );
      await step.do('save-created-product', () =>
        this.env.DB.prepare(
          'UPDATE designs SET product_id=?,mockup_url=?,mockups_json=? WHERE id=?',
        )
          .bind(
            product.productId,
            validMockup(product.images),
            JSON.stringify(mockupGallery(product.images, design.color)),
            id,
          )
          .run()
          .then(() => undefined),
      );
      const completionDeadline = await step.do(
        'checkout-completion-deadline',
        async () => Date.now() + CHECKOUT_COMPLETION_MS,
      );
      const completion = new FourthwallScheduler(this.env, step, {
        ...job,
        deadline: completionDeadline,
      });
      const details = await completion.request('get-created-product', {
        path: `/products/${encodeURIComponent(product.productId)}`,
      });
      await step.do('prepare-checkout', async () => {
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
          "UPDATE designs SET status='ready',checkout_url=?,mockup_url=?,mockups_json=?,error=NULL,queue_deadline=NULL,queue_reason=NULL WHERE id=?",
        )
          .bind(checkout, mockups[0].url, JSON.stringify(mockups), id)
          .run();
      });
      return { designId: id, productId: product.productId };
    } catch (error) {
      await step.do('record-job-failure', () => recordJobFailure(this.env, job, error));
      return { designId: id, status: (await getDesign(this.env, { id, address })).status };
    }
  }
}
