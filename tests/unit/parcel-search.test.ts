import { expect, test } from 'bun:test';
import { TERRAFORMS, type ParcelFacets } from '../../shared/types';
import {
  matchingParcelCount,
  parcelIdFromSearch,
  searchOptions,
} from '../../src/lib/parcel-search';

const facets: ParcelFacets = {
  levels: [1, 17, 18],
  zones: ['Alto', 'Kairo', 'Nightrose'],
  combinations: [
    { level: 1, zone: 'Kairo', count: 13 },
    { level: 17, zone: 'Alto', count: 2 },
    { level: 18, zone: 'Alto', count: 3 },
    { level: 17, zone: 'Nightrose', count: 4 },
  ],
};
const empty = { level: '', zone: '' };

test.each([
  '589',
  '#589',
  'parcel 589',
  ' Parcel #589 ',
  `https://opensea.io/item/ethereum/${TERRAFORMS}/589`,
  `https://www.opensea.io/assets/ethereum/${TERRAFORMS}/589/?ref=test`,
])('extracts parcel ID from %s', (query) => expect(parcelIdFromSearch(query)).toBe(589));

test.each([
  '0',
  '11105',
  '1.5',
  '1e3',
  '-589',
  'abc589',
  '',
  `https://example.com/item/ethereum/${TERRAFORMS}/589`,
  `https://opensea.io/item/base/${TERRAFORMS}/589`,
  `https://opensea.io/item/ethereum/0x${'1'.repeat(40)}/589`,
])('rejects unrelated or invalid parcel input %s', (query) =>
  expect(parcelIdFromSearch(query)).toBeNull(),
);

test('counts use the whole matrix with intersection semantics', () => {
  expect([
    matchingParcelCount(facets, empty),
    matchingParcelCount(facets, { level: '', zone: 'Alto' }),
    matchingParcelCount(facets, { level: '17', zone: 'Alto' }),
    matchingParcelCount(facets, { level: '1', zone: 'Alto' }),
  ]).toEqual([22, 5, 2, 0]);
});
test('zone suggestions exclude combinations absent from the active level', () => {
  expect(
    searchOptions('zones', facets, { level: '1', zone: '' }).map(({ label, count }) => ({
      label,
      count,
    })),
  ).toEqual([{ label: 'zone Kairo', count: 13 }]);
});
test.each(['levels', 'lvls'])(
  '%s suggestions exclude levels absent from the active zone',
  (query) => {
    expect(
      searchOptions(query, facets, { level: '', zone: 'Alto' }).map(({ label, count }) => ({
        label,
        count,
      })),
    ).toEqual([
      { label: 'lvl 17', count: 2 },
      { label: 'lvl 18', count: 3 },
    ]);
  },
);
test('an exact level does not also match higher levels with the same prefix', () => {
  expect(searchOptions('level 1', facets, empty).map((option) => option.filters?.level)).toEqual([
    '1',
  ]);
});
test.each(['lvl 17 alto', 'level 17 zone alto', 'level 17 in alto', 'alto level 17'])(
  'combines both filters from %s',
  (query) => {
    expect(searchOptions(query, facets, empty)).toMatchObject([
      { filters: { level: '17', zone: 'Alto' }, count: 2 },
    ]);
  },
);
test('an incompatible zone offers an explicit action to remove the active level', () => {
  expect(searchOptions('alto', facets, { level: '1', zone: '' })).toMatchObject([
    {
      label: 'View Alto across all lvls',
      filters: { level: '', zone: 'Alto' },
      count: 5,
      description: 'Alto isn’t on lvl 1.',
    },
  ]);
});
test('an incompatible level offers an explicit action to remove the active zone', () => {
  expect(searchOptions('lvl 1', facets, { level: '', zone: 'Alto' })).toMatchObject([
    {
      label: 'View all zones on lvl 1',
      filters: { level: '1', zone: '' },
      count: 13,
    },
  ]);
});
test('an incompatible combined phrase offers both recovery paths', () => {
  expect(searchOptions('level 1 alto', facets, empty).map((option) => option.filters)).toEqual([
    { level: '', zone: 'Alto' },
    { level: '1', zone: '' },
  ]);
});
test('replacing a filter counts against the other filter only', () => {
  expect(searchOptions('nightrose', facets, { level: '17', zone: 'Alto' })).toMatchObject([
    {
      filters: { level: '17', zone: 'Nightrose' },
      count: 4,
    },
  ]);
});
test('legacy responses do not invent counts or reject unknown combinations', () => {
  expect(
    searchOptions('alto', { levels: [1], zones: ['Alto'] }, { level: '1', zone: '' }),
  ).toMatchObject([{ label: 'zone Alto', count: undefined }]);
});
