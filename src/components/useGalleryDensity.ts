import { useCallback, useState, useSyncExternalStore } from 'react';

const DENSITY_STORAGE_KEY = 'parcel-wear:gallery-columns';
const MOBILE_QUERY = '(max-width: 700px)';
const TABLET_QUERY = '(max-width: 1100px)';
const MOBILE = { min: 1, max: 5, initial: 2 };
const TABLET = { min: 2, max: 10, initial: 4 };
const DESKTOP = { min: 3, max: 16, initial: 6 };

function savedColumns() {
  try {
    const stored = localStorage.getItem(DENSITY_STORAGE_KEY);
    if (stored === null) return undefined;
    const columns = Number(stored);
    return Number.isInteger(columns) && columns > 0 ? columns : undefined;
  } catch {
    return undefined;
  }
}

function galleryLayout() {
  if (window.matchMedia(MOBILE_QUERY).matches) return MOBILE;
  if (window.matchMedia(TABLET_QUERY).matches) return TABLET;
  return DESKTOP;
}

function subscribeToLayout(onChange: () => void) {
  const queries = [MOBILE_QUERY, TABLET_QUERY].map((query) => window.matchMedia(query));
  queries.forEach((query) => query.addEventListener('change', onChange));
  return () => queries.forEach((query) => query.removeEventListener('change', onChange));
}

export function useGalleryDensity() {
  const layout = useSyncExternalStore(subscribeToLayout, galleryLayout, () => DESKTOP);
  const [requestedColumns, setRequestedColumns] = useState<number | undefined>(savedColumns);
  const setColumns = useCallback((columns: number) => {
    setRequestedColumns(columns);
    try {
      localStorage.setItem(DENSITY_STORAGE_KEY, String(columns));
    } catch {
      // Zoom remains usable when browser storage is unavailable.
    }
  }, []);
  const columns = Math.max(layout.min, Math.min(layout.max, requestedColumns ?? layout.initial));
  return { columns, min: layout.min, max: layout.max, setColumns, isMobile: layout === MOBILE };
}
