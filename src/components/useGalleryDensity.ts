import { useState, useSyncExternalStore } from 'react';

const MOBILE_QUERY = '(max-width: 700px)';
const TABLET_QUERY = '(max-width: 1100px)';
const MOBILE = { min: 1, max: 5, initial: 2 };
const TABLET = { min: 2, max: 10, initial: 4 };
const DESKTOP = { min: 3, max: 16, initial: 6 };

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
  const [requestedColumns, setColumns] = useState<number>();
  const columns = Math.max(layout.min, Math.min(layout.max, requestedColumns ?? layout.initial));
  return { columns, min: layout.min, max: layout.max, setColumns, isMobile: layout === MOBILE };
}
