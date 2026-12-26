import { MAX_TOKEN_ID, TERRAFORMS, type ParcelFacets } from '../../shared/types';

export type ParcelFilters = { level: string; zone: string };
export type SearchOption = {
  key: string;
  group: 'Parcels' | 'Matches' | 'Levels' | 'Zones' | 'Other results';
  label: string;
  count?: number;
  description?: string;
  parcelId?: number;
  filters?: ParcelFilters;
};

export function parcelIdFromSearch(query: string): number | null {
  let candidate = query.trim();
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const url = new URL(candidate);
      if (url.protocol !== 'https:' || !['opensea.io', 'www.opensea.io'].includes(url.hostname))
        return null;
      const match = url.pathname.match(
        /^\/(?:item|assets)\/ethereum\/(0x[a-f0-9]{40})\/(\d+)\/?$/i,
      );
      if (!match || match[1].toLowerCase() !== TERRAFORMS) return null;
      candidate = match[2];
    } catch {
      return null;
    }
  }
  const token = candidate.match(/^(?:parcel\s*#?\s*|#)?(\d+)$/i)?.[1];
  if (!token) return null;
  const id = Number(token);
  return Number.isSafeInteger(id) && id >= 1 && id <= MAX_TOKEN_ID ? id : null;
}

export function matchingParcelCount(facets: ParcelFacets, filters: ParcelFilters) {
  return facets.combinations?.reduce((total, row) => {
    if (filters.level && String(row.level) !== filters.level) return total;
    if (filters.zone && row.zone !== filters.zone) return total;
    return total + row.count;
  }, 0);
}

function filterOption(facets: ParcelFacets, filters: ParcelFilters, label: string): SearchOption {
  return {
    key: `${filters.level}:${filters.zone}`,
    group: 'Matches',
    label,
    count: matchingParcelCount(facets, filters),
    filters,
  };
}

function alternatives(facets: ParcelFacets, filters: ParcelFilters): SearchOption[] {
  const description = `${filters.zone} isn’t on level ${filters.level}.`;
  return [
    filterOption(
      facets,
      { level: '', zone: filters.zone },
      `View ${filters.zone} across all levels`,
    ),
    filterOption(
      facets,
      { level: filters.level, zone: '' },
      `View all zones on level ${filters.level}`,
    ),
  ]
    .filter((option) => option.count !== 0)
    .map((option) => ({
      ...option,
      group: 'Other results',
      description,
    }));
}

export function searchOptions(
  query: string,
  facets: ParcelFacets,
  filters: ParcelFilters,
): SearchOption[] {
  const search = query
    .trim()
    .toLowerCase()
    .replace(/\blvl\b/g, 'level')
    .replace(/^levels$/, 'level')
    .replace(/^zones$/, 'zone');
  const parcelId = parcelIdFromSearch(query);
  const parcel: SearchOption[] =
    parcelId === null
      ? []
      : [
          {
            key: `parcel:${parcelId}`,
            group: 'Parcels',
            label: `Open parcel #${parcelId}`,
            parcelId,
          },
        ];
  const levelMatch = search.match(/\blevel\s*[:#]?\s*(\d+)\b/);
  const zoneQuery = (levelMatch ? search.replace(levelMatch[0], '') : search)
    .trim()
    .replace(/^(?:and\s+|in\s+)?(?:zone\b\s*)?/, '')
    .trim();

  if (levelMatch && zoneQuery) {
    const level = String(Number(levelMatch[1]));
    if (!facets.levels.includes(Number(level))) return [];
    return facets.zones
      .filter((zone) => zone.toLowerCase().includes(zoneQuery))
      .flatMap((zone) => {
        const next = { level, zone };
        const option = filterOption(facets, next, `Level ${level} · ${zone}`);
        return option.count === 0 ? alternatives(facets, next) : [option];
      });
  }

  const levels: SearchOption[] = facets.levels
    .filter((level) =>
      levelMatch ? level === Number(levelMatch[1]) : `level ${level}`.includes(search),
    )
    .flatMap((level) => {
      const next = { ...filters, level: String(level) };
      const option = filterOption(facets, next, `level ${level}`);
      if (option.count === 0) return levelMatch ? alternatives(facets, next).slice(1) : [];
      return [{ ...option, group: 'Levels' }];
    });
  const zones: SearchOption[] = levelMatch
    ? []
    : facets.zones
        .filter(
          (zone) =>
            `zone ${zone.toLowerCase()}`.includes(search) ||
            (zoneQuery && zone.toLowerCase().includes(zoneQuery)),
        )
        .flatMap((zone) => {
          const next = { ...filters, zone };
          const option = filterOption(facets, next, `zone ${zone}`);
          if (option.count === 0) return zoneQuery ? alternatives(facets, next).slice(0, 1) : [];
          return [{ ...option, group: 'Zones' }];
        });
  return [...parcel, ...levels, ...zones];
}
