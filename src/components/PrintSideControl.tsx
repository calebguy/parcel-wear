import type { PrintRegion } from '../../shared/types';

export function PrintSideControl({
  regions,
  region,
  disabled,
  onRegion,
}: {
  regions: PrintRegion[];
  region: PrintRegion;
  disabled: boolean;
  onRegion: (region: string) => void;
}) {
  if (region.side === 'print' || regions.length < 2) return null;

  return (
    <fieldset className="print-side-control" disabled={disabled}>
      <legend className="print-side-label">Print side</legend>
      <div className="print-sides" role="group" aria-label="Print side">
        {regions.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={region.id === item.id}
            onClick={() => onRegion(item.id)}
          >
            {item.side === 'front' ? 'Front only' : 'Back only'}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
