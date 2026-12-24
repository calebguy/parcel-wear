import type { Placement, PrintRegion } from '../../shared/types';
import { DEFAULT_PLACEMENT } from '../lib/print';

export function PlacementControls({
  regions,
  region,
  placement,
  disabled,
  onRegion,
  onPlacement,
  defaultPlacement = DEFAULT_PLACEMENT,
}: {
  regions: PrintRegion[];
  region: PrintRegion;
  placement: Placement;
  disabled: boolean;
  onRegion: (region: string) => void;
  onPlacement: (placement: Placement) => void;
  defaultPlacement?: Placement;
}) {
  return (
    <fieldset className="placement-controls" disabled={disabled}>
      <legend className="sr-only">Print placement</legend>
      {region.side !== 'print' ? (
        <div className="print-side-control">
          <p className="print-side-label">Print side</p>
          {regions.length > 1 ? (
            <div className="print-sides" role="group" aria-label="Print side">
              {regions.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  aria-pressed={region.id === item.id}
                  onClick={() => onRegion(item.id)}
                >
                  {item.side === 'front' ? 'Front' : 'Back'}
                </button>
              ))}
            </div>
          ) : null}
          <p className="print-side-note" aria-live="polite">
            Printed on the {region.side} only
          </p>
        </div>
      ) : null}
      <label className="placement-slider">
        <span>
          Size<span>{Math.round(placement.scale * 100)}%</span>
        </span>
        <input
          type="range"
          min="20"
          max="100"
          step="1"
          value={Math.round(placement.scale * 100)}
          onChange={(event) =>
            onPlacement({ ...placement, scale: Number(event.target.value) / 100 })
          }
        />
      </label>
      <details className="placement-details">
        <summary>Adjust placement</summary>
        {(
          [
            { key: 'x', label: 'Horizontal', min: 0 },
            { key: 'y', label: 'Vertical', min: 0 },
          ] as const
        ).map((control) => (
          <label className="placement-slider" key={control.key}>
            <span>
              {control.label}
              <span>{Math.round(placement[control.key] * 100)}%</span>
            </span>
            <input
              type="range"
              min={control.min}
              max="100"
              step="1"
              value={Math.round(placement[control.key] * 100)}
              onChange={(event) =>
                onPlacement({ ...placement, [control.key]: Number(event.target.value) / 100 })
              }
            />
          </label>
        ))}
        <button
          className="placement-reset"
          type="button"
          aria-label="Reset placement"
          title="Reset placement"
          onClick={() => onPlacement({ ...defaultPlacement })}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M3 4v6h6" />
            <path d="M3 10a9 9 0 1 1 2.5 8.5" />
          </svg>
        </button>
      </details>
    </fieldset>
  );
}
