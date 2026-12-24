import type { Placement, PrintRegion } from '../../shared/types';
import { DEFAULT_PLACEMENT } from '../lib/print';

export function PlacementControls({
  regions,
  region,
  placement,
  disabled,
  onRegion,
  onPlacement,
}: {
  regions: PrintRegion[];
  region: PrintRegion;
  placement: Placement;
  disabled: boolean;
  onRegion: (region: string) => void;
  onPlacement: (placement: Placement) => void;
}) {
  return (
    <fieldset className="placement-controls" disabled={disabled}>
      <legend>Print placement</legend>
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
      {(
        [
          { key: 'scale', label: 'Artwork size', min: 20 },
          { key: 'x', label: 'Horizontal position', min: 0 },
          { key: 'y', label: 'Vertical position', min: 0 },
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
        className="text-button"
        type="button"
        onClick={() => onPlacement({ ...DEFAULT_PLACEMENT })}
      >
        Reset placement
      </button>
    </fieldset>
  );
}
