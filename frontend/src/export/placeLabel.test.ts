// Tests for: export/placeLabel.ts — privacy-safe default place labels.
// The rule under test: never pre-fill anything that could identify a house.

import { describe, it, expect } from 'vitest';
import { suggestPlaceLabel } from './placeLabel';

describe('suggestPlaceLabel', () => {
  it.each([
    ['typed street and suburb', 'Glenhuntly Rd, Elsternwick', 'Elsternwick'],
    ['full Nominatim address', '12, Chapel Street, South Yarra, Melbourne, Victoria, 3141, Australia', 'South Yarra'],
    ['named building before the street', 'Smith Residence, 4, Hill Road, Kew, Victoria', 'Kew'],
    ['suburb that starts with St', '9 Acland Street, St Kilda, Victoria', 'St Kilda'],
    ['street with a direction', '5 Beach Road East, Sandringham', 'Sandringham'],
  ])('returns the suburb for a %s', (_name, address, expected) => {
    expect(suggestPlaceLabel(address), `suburb for "${address}"`).toBe(expected);
  });

  it.each([
    ['coordinates', '-37.88500, 145.00000'],
    ['an address without commas', '12 Chapel Street South Yarra'],
    ['a place with no street to anchor on', 'Smith Residence, Kew'],
    ['a named building before an unrecognised street', 'Rose Court, 12, The Strand, Williamstown'],
    ['only a unit after the street', '10 Smith St, Unit 5'],
    ['empty text', ''],
  ])('stays blank for %s', (_name, address) => {
    expect(suggestPlaceLabel(address), `"${address}" is ambiguous, so nothing may be shown`).toBe('');
  });
});
