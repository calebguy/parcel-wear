import { AdditionalPrintPrice } from './ProductPrice';

export function ShirtSideControls({
  side,
  canFlip,
  hasPrint,
  disabled,
  addsSecondPrint,
  additionalPrintCost,
  onFlip,
  onAdd,
}: {
  side: 'front' | 'back';
  canFlip: boolean;
  hasPrint: boolean;
  disabled: boolean;
  addsSecondPrint: boolean;
  additionalPrintCost?: number;
  onFlip: () => void;
  onAdd: () => void;
}) {
  const opposite = side === 'front' ? 'back' : 'front';
  return (
    <>
      <div className="shirt-side-controls">
        <span className="shirt-side-label">{side}</span>
        {canFlip ? (
          <button
            className="text-button placement-icon"
            aria-label={`Show ${opposite} of shirt`}
            title={`Show ${opposite}`}
            disabled={disabled}
            onClick={onFlip}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
              <path d="M3 8h18m-4-4 4 4-4 4M21 16H3m4-4-4 4 4 4" stroke="currentColor" />
            </svg>
          </button>
        ) : null}
      </div>
      {!hasPrint ? (
        <button
          className="text-button add-side-artwork"
          aria-label={`Add ${side} print`}
          title={`Add captured artwork to ${side}`}
          disabled={disabled}
          onClick={onAdd}
        >
          <span>add {side} print</span>
          {addsSecondPrint ? <AdditionalPrintPrice cost={additionalPrintCost} /> : null}
        </button>
      ) : null}
    </>
  );
}
