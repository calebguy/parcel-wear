import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { PrintedItem, PrintedPage } from '../../shared/printed';
import type { Parcel } from '../../shared/types';
import { api, message } from '../lib/api';
import { ParcelSearch, type ParcelFacets, type ParcelFilters } from './ParcelSearch';
import { useGalleryDensity } from './useGalleryDensity';
import { useGalleryPinch } from './useGalleryPinch';
import { ParcelImage } from './ParcelImage';

const DENSITY_HAPTIC_MS = 8;

type Page = {
  parcels: (Parcel & { printed?: PrintedItem })[];
  cursor: string | null;
  filters?: ParcelFacets;
  total?: number;
};
export function ParcelExplorer({
  onSelect,
  collection = 'explore',
  onSelectPrinted,
  compact = false,
  searchTarget,
  controlsTarget,
  selectedId = null,
  selectedItemId = null,
  hidden = false,
  viewer,
  viewerDetails,
  panel,
  printing = false,
  navigationLocked = false,
}: {
  onSelect: (id: number) => void;
  collection?: 'explore' | 'printed';
  onSelectPrinted?: (item: PrintedItem) => void;
  compact?: boolean;
  searchTarget?: HTMLElement | null;
  controlsTarget?: HTMLElement | null;
  selectedId?: number | null;
  selectedItemId?: string | null;
  hidden?: boolean;
  viewer?: ReactNode;
  viewerDetails?: ReactNode;
  panel?: ReactNode;
  printing?: boolean;
  navigationLocked?: boolean;
}) {
  const [page, setPage] = useState<Page>({ parcels: [], cursor: null });
  const [filters, setFilters] = useState<ParcelFilters>({ level: '', zone: '' });
  const { level, zone, parcel: parcelFilter } = filters;
  const fullDensity = useGalleryDensity();
  const selection = selectedItemId ?? selectedId;
  const split = selection !== null;
  const density = split
    ? {
        columns: Math.max(1, Math.ceil(fullDensity.columns / 2)),
        min: Math.max(1, Math.ceil(fullDensity.min / 2)),
        max: Math.ceil(fullDensity.max / 2),
        setColumns: (columns: number) => fullDensity.setColumns(columns * 2),
      }
    : fullDensity;
  const pane = useRef<HTMLElement>(null);
  const fullScroll = useRef(0);
  const lastSelection = useRef<string | number | null>(null);
  const hasAnchoredViewer = useRef(false);
  useEffect(() => {
    if (split || hidden) return;
    const rememberScroll = () => {
      fullScroll.current = window.scrollY;
    };
    window.addEventListener('scroll', rememberScroll, { passive: true });
    return () => window.removeEventListener('scroll', rememberScroll);
  }, [split, hidden]);
  useLayoutEffect(() => {
    if (hidden) {
      window.scrollTo(0, 0);
      return;
    }
    if (!split) {
      window.scrollTo(0, fullScroll.current);
      pane.current
        ?.querySelector<HTMLAnchorElement>(
          `[data-gallery-id="${CSS.escape(String(lastSelection.current))}"]`,
        )
        ?.focus({ preventScroll: true });
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [split, hidden]);
  useLayoutEffect(() => {
    if (selection === null || hidden) {
      hasAnchoredViewer.current = false;
      return;
    }
    lastSelection.current = selection;
    if (hasAnchoredViewer.current) return;
    hasAnchoredViewer.current = true;
    const card = pane.current?.querySelector<HTMLAnchorElement>(
      `[data-gallery-id="${CSS.escape(String(selection))}"]`,
    );
    if (card) {
      card.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    }
  }, [selection, hidden]);
  function selectParcel(id: number) {
    if (!split) fullScroll.current = window.scrollY;
    onSelect(id);
  }
  function selectPrinted(item: PrintedItem) {
    if (!split) fullScroll.current = window.scrollY;
    onSelectPrinted?.(item);
  }
  const grid = useRef<HTMLDivElement>(null);
  useGalleryPinch(grid, {
    enabled: !compact && !hidden && !(split && fullDensity.isMobile),
    ...density,
    onChange: density.setColumns,
  });
  const [cursor, setCursor] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [skeletonCount, setSkeletonCount] = useState(density.columns * 2);
  useLayoutEffect(() => {
    if (!loading || cursor || compact || hidden) return;
    const element = grid.current;
    if (!element) return;
    const fillViewport = () => {
      const skeleton = element.querySelector('.parcel-skeleton');
      if (!skeleton) return;
      const bounds = element.getBoundingClientRect();
      const tile = skeleton.getBoundingClientRect();
      if (!tile.width || !tile.height) return;
      const style = getComputedStyle(element);
      if (style.display === 'flex') {
        const gap = Number.parseFloat(style.columnGap) || 0;
        setSkeletonCount(Math.ceil(bounds.width / (tile.width + gap)));
        return;
      }
      const gap = Number.parseFloat(style.rowGap) || 0;
      const height = window.innerHeight - Math.max(0, bounds.top);
      const rows = Math.max(1, Math.ceil((height + gap) / (tile.height + gap)));
      setSkeletonCount(density.columns * rows);
    };
    fillViewport();
    const observer = new ResizeObserver(fillViewport);
    observer.observe(element);
    window.addEventListener('resize', fillViewport);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fillViewport);
    };
  }, [loading, cursor, compact, hidden, split, density.columns]);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    if (level) params.set('level', level);
    if (zone) params.set('zone', zone);
    if (parcelFilter) params.set('parcel', parcelFilter);
    const response =
      collection === 'printed'
        ? api<PrintedPage>(`/api/printed?${params}`, { signal: controller.signal }).then(
            (result): Page => ({
              ...result,
              parcels: result.items.map((item) => ({
                id: item.parcelId,
                name: item.kind,
                traits: [],
                image: item.images[0]?.url,
                printed: item,
              })),
            }),
          )
        : api<Page>(`/api/explore?${params}`, { signal: controller.signal });
    void response
      .then((next) => {
        if (controller.signal.aborted) return;
        setPage((previous) => ({
          ...next,
          cursor: next.cursor === cursor ? null : next.cursor,
          parcels: cursor
            ? [
                ...new Map(
                  [...previous.parcels, ...next.parcels].map((parcel) => [
                    parcel.printed?.id ?? parcel.id,
                    parcel,
                  ]),
                ).values(),
              ]
            : next.parcels,
        }));
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(message(failure));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [cursor, reload, level, zone, parcelFilter, collection]);

  useEffect(() => {
    if (compact || hidden || loading || error || !page.cursor || !sentinel.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setLoading(true);
        setCursor(page.cursor);
      },
      { rootMargin: '1200px 0px' },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [compact, hidden, loading, error, page.cursor]);

  function changeFilters(next: ParcelFilters) {
    if (next.level === level && next.zone === zone && next.parcel === parcelFilter) return;
    setFilters(next);
    setCursor(null);
    setPage((previous) => ({ ...previous, parcels: [], cursor: null, total: undefined }));
    setLoading(true);
    setError('');
  }

  function changeDensity(columns: number) {
    const nextColumns = Math.max(density.min, Math.min(density.max, columns));
    if (nextColumns === density.columns) return;
    density.setColumns(nextColumns);
    try {
      navigator.vibrate?.(DENSITY_HAPTIC_MS);
    } catch {
      // Browser haptic restrictions must not interrupt grid controls.
    }
  }

  function adjustDensity(button: HTMLButtonElement, columns: number) {
    const nextColumns = Math.max(density.min, Math.min(density.max, columns));
    if (nextColumns === density.min || nextColumns === density.max) {
      button.parentElement?.querySelector('input')?.focus({ preventScroll: true });
    }
    changeDensity(nextColumns);
  }

  const controls = (
    <div className="gallery-controls">
      <div className="gallery-results">
        {!error && (page.total !== undefined || page.parcels.length > 0 || !loading) ? (
          <span className="gallery-result-count">
            {(page.total ?? page.parcels.length).toLocaleString()}
            <span className="sr-only">
              {collection === 'printed' ? ' printed products' : ' parcels'}
            </span>
          </span>
        ) : null}
      </div>
      <div className="placement-slider gallery-density" role="group" aria-label="Grid density">
        <button
          type="button"
          aria-label="Smaller parcels"
          disabled={density.columns >= density.max}
          onClick={(event) => adjustDensity(event.currentTarget, density.columns + 1)}
        >
          −
        </button>
        <span className="gallery-density-track">
          <input
            type="range"
            aria-label="Parcel size"
            min={density.min}
            max={density.max}
            step="1"
            value={density.min + density.max - density.columns}
            aria-valuetext={`${density.columns} parcels per row`}
            onChange={(event) =>
              changeDensity(density.min + density.max - Number(event.target.value))
            }
          />
          <span className="gallery-density-ticks" aria-hidden="true">
            {Array.from({ length: density.max - density.min + 1 }, (_, index) => (
              <span
                key={density.min + index}
                style={{ left: `${(index / Math.max(1, density.max - density.min)) * 100}%` }}
              />
            ))}
          </span>
        </span>
        <button
          type="button"
          aria-label="Larger parcels"
          disabled={density.columns <= density.min}
          onClick={(event) => adjustDensity(event.currentTarget, density.columns - 1)}
        >
          +
        </button>
      </div>
    </div>
  );
  return (
    <div
      className={`gallery-workspace${split ? ' is-viewing' : ''}${printing ? ' is-printing' : ''}`}
      hidden={hidden}
    >
      {viewer}
      <section
        ref={pane}
        className={compact ? 'explorer explorer-compact' : 'explorer'}
        aria-label={collection === 'printed' ? 'Printed purchases' : 'Explore terraforms'}
      >
        {compact ? (
          <div className="explorer-heading">
            <h2>keep exploring</h2>
          </div>
        ) : null}
        {!compact && !hidden && searchTarget
          ? createPortal(
              <ParcelSearch
                facets={page.filters ?? { levels: [], zones: [] }}
                filters={filters}
                mobileControls={controls}
                disabled={navigationLocked}
                onSelect={
                  collection === 'printed'
                    ? (id) => changeFilters({ level: '', zone: '', parcel: String(id) })
                    : selectParcel
                }
                collection={collection}
                onChange={changeFilters}
              />,
              searchTarget,
            )
          : null}
        <div
          ref={grid}
          className="parcel-grid"
          aria-busy={loading}
          style={
            compact
              ? undefined
              : { gridTemplateColumns: `repeat(${density.columns}, minmax(0, 1fr))` }
          }
        >
          {(compact ? page.parcels.slice(0, 6) : page.parcels).map((parcel) => (
            <a
              className="explore-card"
              data-parcel-id={parcel.id}
              data-gallery-id={parcel.printed?.id ?? parcel.id}
              aria-current={(parcel.printed?.id ?? parcel.id) === selection ? 'true' : undefined}
              role={parcel.printed ? 'button' : undefined}
              aria-label={
                parcel.printed
                  ? `View printed parcel #${parcel.id} ${parcel.printed.kind}`
                  : `Parcel #${parcel.id}, ${parcel.name}`
              }
              href={parcel.printed ? '/?view=printed' : `/?parcel=${parcel.id}`}
              onKeyDown={(event) => {
                if (parcel.printed && event.key === ' ') {
                  event.preventDefault();
                  selectPrinted(parcel.printed);
                }
              }}
              key={parcel.printed?.id ?? parcel.id}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                if (parcel.printed) selectPrinted(parcel.printed);
                else selectParcel(parcel.id);
              }}
            >
              {parcel.image ? (
                <ParcelImage
                  key={parcel.image}
                  src={parcel.image}
                  srcSet={parcel.imageSrcSet}
                  sizes={
                    compact
                      ? '(max-width: 700px) 33vw, (max-width: 1100px) 17vw, 130px'
                      : `${(split ? 50 : 100) / density.columns}vw`
                  }
                  alt={
                    parcel.printed
                      ? `Parcel #${parcel.id} on a ${parcel.printed.color} ${parcel.printed.kind}`
                      : `Parcel #${parcel.id}`
                  }
                />
              ) : (
                <span className="explore-placeholder">{`{${parcel.id}}`}</span>
              )}
              <span className="explore-caption">
                <span>#{parcel.id}</span>
                <small>· {parcel.name.replace(/^level\b/i, 'lvl')}</small>
              </span>
            </a>
          ))}
          {loading
            ? Array.from(
                { length: compact ? 3 : cursor ? density.columns : skeletonCount },
                (_, index) => (
                  <div className="parcel-skeleton" key={`skeleton-${index}`} aria-hidden="true" />
                ),
              )
            : null}
          {!compact ? <div className="gallery-sentinel" ref={sentinel} aria-hidden="true" /> : null}
        </div>
        {loading ? (
          <p role="status" className="sr-only">
            loading parcels…
          </p>
        ) : null}
        {error ? (
          <div>
            <p role="alert" className="small-note">
              {error}
            </p>
            <button
              onClick={() => {
                setError('');
                setLoading(true);
                setReload((value) => value + 1);
              }}
            >
              retry gallery
            </button>
          </div>
        ) : null}
        {!loading && !error && !page.parcels.length ? (
          <div className="gallery-empty" role="status">
            <p className="small-note">
              {parcelFilter
                ? `No printed products for parcel #${parcelFilter}.`
                : level && zone
                  ? `No parcels in ${zone} on level ${level}.`
                  : level
                    ? `No parcels on level ${level}.`
                    : zone
                      ? `No parcels in ${zone}.`
                      : collection === 'printed'
                        ? 'No printed products found.'
                        : 'No parcels found.'}
            </p>
            {parcelFilter ? (
              <button className="search-reset" onClick={() => changeFilters({ level, zone })}>
                remove parcel #{parcelFilter}
              </button>
            ) : null}
            {level ? (
              <button className="search-reset" onClick={() => changeFilters({ level: '', zone })}>
                remove level {level}
              </button>
            ) : null}
            {zone ? (
              <button className="search-reset" onClick={() => changeFilters({ level, zone: '' })}>
                remove zone {zone}
              </button>
            ) : null}
          </div>
        ) : null}
        {!compact && !hidden && controlsTarget ? createPortal(controls, controlsTarget) : null}
      </section>
      {viewerDetails ? <div className="carousel-details">{viewerDetails}</div> : null}
      {panel}
    </div>
  );
}
