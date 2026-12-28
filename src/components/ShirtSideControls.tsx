export function ShirtSideControls({
  side,
  canFlip,
  hasPrint,
  disabled,
  onFlip,
  onAdd,
}: {
  side: 'front' | 'back';
  canFlip: boolean;
  hasPrint: boolean;
  disabled: boolean;
  onFlip: () => void;
  onAdd: () => void;
}) {
  const opposite = side === 'front' ? 'back' : 'front';
  return (
    <>
      <div className="shirt-side-controls">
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
          aria-label={`Add artwork to ${side}`}
          title={`Add captured artwork to ${side}`}
          disabled={disabled}
          onClick={onAdd}
        >
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" aria-hidden="true">
            <path d="M12 3v18M3 12h18" stroke="currentColor" />
          </svg>
        </button>
      ) : null}
    </>
  );
}
