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
    </section>
  );
}
