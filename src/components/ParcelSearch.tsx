import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ParcelFacets } from '../../shared/types';
import { searchOptions, type ParcelFilters, type SearchOption } from '../lib/parcel-search';
export type { ParcelFacets } from '../../shared/types';
export type { ParcelFilters } from '../lib/parcel-search';

const SEARCH_GROUPS = ['Parcels', 'Matches', 'Levels', 'Zones', 'Other results'] as const;

export function ParcelSearch({
  facets,
  filters,
  collection = 'explore',
  mobileControls,
  onChange,
  onSelect,
  disabled = false,
}: {
  collection?: 'explore' | 'printed';
  disabled?: boolean;
  mobileControls?: ReactNode;
  facets: ParcelFacets;
  filters: ParcelFilters;
  onChange: (filters: ParcelFilters) => void;
  onSelect: (id: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const search = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const options = [
    ...new Map(
      searchOptions(query, facets, filters).map((option) => [
        option.key,
        collection === 'printed' && option.parcelId !== undefined
          ? { ...option, label: `View prints of parcel #${option.parcelId}` }
          : option,
      ]),
    ).values(),
  ].sort((a, b) => SEARCH_GROUPS.indexOf(a.group) - SEARCH_GROUPS.indexOf(b.group));
  const activeIndex = Math.min(active, options.length - 1);

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !search.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [open]);

  useEffect(() => {
    if (open)
      list.current
        ?.querySelectorAll('[role=option]')
        [activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, query]);

  function choose(option: SearchOption) {
    setQuery('');
    setOpen(false);
    setActive(0);
    if (option.parcelId !== undefined) onSelect(option.parcelId);
    else if (option.filters) onChange({ ...option.filters, parcel: undefined });
  }

  return (
    <div
      ref={search}
      className="parcel-search"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className="search-trigger"
        aria-label="Search parcels"
        disabled={disabled}
        onClick={() => {
          setOpen(true);
          input.current?.focus({ preventScroll: true });
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="m15.5 15.5 5 5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      <div className="parcel-search-field">
        {filters.level || filters.zone || filters.parcel ? (
          <div className="search-filters">
            {(['level', 'zone', 'parcel'] as const)
              .filter((kind) => filters[kind])
              .map((kind) => (
                <button
                  className="search-filter"
                  key={kind}
                  aria-label={`Remove ${kind} ${filters[kind]} filter`}
                  onClick={() => {
                    onChange({ ...filters, [kind]: '' });
                    input.current?.focus();
                  }}
                >
                  {kind === 'level' ? 'lvl' : kind} {filters[kind]}{' '}
                  <span aria-hidden="true">×</span>
                </button>
              ))}
            {filters.level && filters.zone ? (
              <button
                type="button"
                className="search-reset"
                onClick={() => {
                  onChange({ level: '', zone: '' });
                  input.current?.focus();
                }}
              >
                clear all
              </button>
            ) : null}
          </div>
        ) : null}
        <input
          ref={input}
          role="combobox"
          disabled={disabled}
          aria-label="Search parcels, levels, and zones"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          placeholder="search parcels, lvls, zones…"
          value={query}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setOpen(false);
              return;
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setOpen(true);
              const direction = event.key === 'ArrowDown' ? 1 : -1;
              setActive(
                open ? Math.max(0, Math.min(options.length - 1, activeIndex + direction)) : 0,
              );
            }
            if (event.key === 'Enter' && open && options[activeIndex]) {
              event.preventDefault();
              choose(options[activeIndex]);
            }
          }}
        />
        {query ? (
          <button
            className="search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              setActive(0);
              input.current?.focus();
            }}
          >
            ×
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="parcel-search-menu">
          {mobileControls ? <div className="mobile-search-controls">{mobileControls}</div> : null}
          <div ref={list} id={listId} role="listbox" aria-label="Parcel search suggestions">
            {SEARCH_GROUPS.map((group) => {
              const matches = options.filter((option) => option.group === group);
              if (!matches.length) return null;
              return (
                <div role="group" aria-label={group} key={group}>
                  <div className="search-group-heading" aria-hidden="true">
                    {group === 'Levels' ? 'lvls' : group}
                  </div>
                  {matches.map((option) => {
                    const index = options.indexOf(option);
                    return (
                      <div
                        key={option.key}
                        id={`${listId}-${index}`}
                        role="option"
                        aria-label={option.label}
                        aria-description={[
                          option.description,
                          option.count === undefined
                            ? ''
                            : `${option.count} ${collection === 'printed' ? 'printed products' : 'parcels'}`,
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        aria-selected={index === activeIndex}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choose(option)}
                      >
                        <span className="search-option-label">{option.label}</span>
                        {option.count !== undefined ? (
                          <span className="search-option-count">
                            {option.count.toLocaleString()}{' '}
                            {collection === 'printed'
                              ? option.count === 1
                                ? 'print'
                                : 'prints'
                              : option.count === 1
                                ? 'parcel'
                                : 'parcels'}
                          </span>
                        ) : null}
                        {option.description ? (
                          <small className="search-option-description">{option.description}</small>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {!options.length ? <p role="status">no matches — try a token id, lvl, or zone</p> : null}
        </div>
      ) : null}
    </div>
  );
}
