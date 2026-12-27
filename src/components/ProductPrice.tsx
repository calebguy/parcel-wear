import type { PriceEstimate } from '../../shared/types';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function PriceNotice({ estimate, status }: { estimate?: PriceEstimate; status?: string }) {
  if (status === 'ready')
    return (
      <p className="small-note">
        This saved design keeps its original price. Confirm the price at checkout.
      </p>
    );
  if (!estimate)
    return <p className="small-note">Price estimate unavailable. Final price at checkout.</p>;
  return null;
}

export function ProductPrice({ estimate, status }: { estimate?: PriceEstimate; status?: string }) {
  if (!estimate || status === 'ready') return null;
  return (
    <span
      className="product-price"
      aria-label={`Estimated price: ${dollars.format(estimate.total)} USD`}
    >
      ~{dollars.format(estimate.total)}
    </span>
  );
}
