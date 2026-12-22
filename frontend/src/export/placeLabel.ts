// placeLabel.ts — suggests a place name that is safe to show in a public video.
// Exported videos are meant for social media, so anything ambiguous becomes a
// blank label for the user to fill in rather than a possible home address.

const STREET_TYPES = [
  'street', 'st', 'road', 'rd', 'avenue', 'ave', 'av', 'lane', 'ln', 'drive', 'dr',
  'court', 'ct', 'crescent', 'cres', 'place', 'pl', 'parade', 'pde', 'boulevard', 'blvd',
  'highway', 'hwy', 'terrace', 'tce', 'grove', 'gr', 'close', 'cl', 'way', 'esplanade',
  'circuit', 'cct', 'square', 'sq', 'freeway', 'fwy', 'walk', 'mews', 'quay',
];

// The street type must end the segment so that "St Kilda" is not read as a street.
const STREET_PATTERN = new RegExp(
  `\\s(${STREET_TYPES.join('|')})\\.?(\\s(north|south|east|west|n|s|e|w))?$`, 'i',
);

// suggestPlaceLabel returns the segment after the street, normally the suburb.
// A number there is a house or unit, meaning the "street" was really a named
// building ("Rose Court, 12, The Strand"), so what follows may be the street.
export function suggestPlaceLabel(address: string): string {
  const segments = address.split(',').map(segment => segment.trim());
  const streetIndex = segments.findLastIndex(segment => STREET_PATTERN.test(segment));
  if (streetIndex === -1) return '';

  const segmentAfterStreet = segments.slice(streetIndex + 1).find(segment => segment !== '') ?? '';
  return /\d/.test(segmentAfterStreet) ? '' : segmentAfterStreet;
}
