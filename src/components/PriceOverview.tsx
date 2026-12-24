import type { PriceEstimate } from '../../shared/types';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function PriceOverview({ estimate, status }: { estimate?: PriceEstimate; status?: string }) {
  if (status === 'ready')
    return (
      <p className="small-note">
        This saved design keeps its original price. Confirm the price at checkout.
      </p>
    );
  if (!estimate)
    return <p className="small-note">Price estimate unavailable. Final price at checkout.</p>;
  return (
    <section className="price-overview" aria-label="Price overview" aria-live="polite">
      <div className="price-total">
        <span>estimated price</span>
        <span>{dollars.format(estimate.total)} usd</span>
      </div>
      <details className="price-breakdown">
        <summary>price breakdown</summary>
        <dl>
          <div>
            <dt>product + printing</dt>
            <dd>{dollars.format(estimate.base)}</dd>
          </div>
          <div>
            <dt>parcel wear margin</dt>
            <dd>{dollars.format(estimate.margin)}</dd>
          </div>
        </dl>
      </details>
      <p className="small-note">Shipping and taxes calculated at checkout.</p>
    </section>
  );
}
