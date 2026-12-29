import type { PriceEstimate } from '../../shared/types';

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

type PriceProps = { estimate?: PriceEstimate; status?: string; additionalPrint?: boolean };

export function PriceNotice({ estimate, status }: PriceProps) {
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

export function ProductPrice({ estimate, status, additionalPrint }: PriceProps) {
  if (!estimate || status === 'ready') return null;
  const additionalCost = additionalPrint ? estimate.additionalPrintCost : 0;
  const incomplete = additionalCost === undefined;
  const total = estimate.total + (additionalCost ?? 0);
  return (
    <span
      className="product-price"
      aria-label={`Estimated price: ${dollars.format(total)} USD${incomplete ? ', plus an additional print' : ''}`}
    >
      ~{dollars.format(total)}
      {incomplete ? '+' : ''}
    </span>
  );
}

export function AdditionalPrintPrice({ cost }: { cost?: number }) {
  return (
    <span className="additional-print-price">
      {cost === undefined ? 'extra cost at checkout' : `~+${dollars.format(cost)}`}
    </span>
  );
}
