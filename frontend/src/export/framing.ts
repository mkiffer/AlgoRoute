// framing.ts — positions the map inside the exported portrait frame.
// Uses the same Web Mercator projection as the tile providers, with fractional
// zoom so the search fills the frame instead of snapping to a whole zoom level.

import type { Coord } from '../types';
import type { TileLayerConfig } from '../config';

export const VIDEO_WIDTH  = 1080;
export const VIDEO_HEIGHT = 1920;

// Keeps the search clear of our text and of the buttons that social apps
// overlay on the top, bottom and right of vertical videos.
export const CONTENT_INSETS = { top: 480, right: 140, bottom: 560, left: 100 };

const BASE_TILE_SIZE = 256;
// Every configured provider serves this level; it also bounds very short routes.
const MAX_ZOOM = 18;
const TILE_SUBDOMAINS = ['a', 'b', 'c'];

export interface Point { x: number; y: number }

// Frame locates the video's top-left corner in world pixels at a given zoom.
export interface Frame { zoom: number; left: number; top: number }

export interface PlacedTile { url: string; x: number; y: number; size: number }

export function fitFrame(coords: Coord[]): Frame {
  if (coords.length === 0) throw new Error('fitFrame needs at least one coordinate');

  // Loop rather than Math.min(...coords): searches can hold tens of thousands
  // of nodes, which exceeds the engine's argument limit.
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
  for (const coord of coords) {
    const { x, y } = projectToUnitSquare(coord);
    west  = Math.min(west, x);
    east  = Math.max(east, x);
    north = Math.min(north, y);
    south = Math.max(south, y);
  }

  const contentWidth  = VIDEO_WIDTH  - CONTENT_INSETS.left - CONTENT_INSETS.right;
  const contentHeight = VIDEO_HEIGHT - CONTENT_INSETS.top  - CONTENT_INSETS.bottom;
  const largestWorldSize = Math.min(contentWidth / (east - west), contentHeight / (south - north));
  const zoom = Math.min(MAX_ZOOM, Math.log2(largestWorldSize / BASE_TILE_SIZE));

  const worldSize = worldSizeAt(zoom);
  return {
    zoom,
    left: (west + east) / 2 * worldSize - (CONTENT_INSETS.left + contentWidth / 2),
    top:  (north + south) / 2 * worldSize - (CONTENT_INSETS.top + contentHeight / 2),
  };
}

export function projectToFrame(coord: Coord, frame: Frame): Point {
  const unit = projectToUnitSquare(coord);
  const worldSize = worldSizeAt(frame.zoom);
  return { x: unit.x * worldSize - frame.left, y: unit.y * worldSize - frame.top };
}

export function tilesCoveringFrame(frame: Frame, layer: TileLayerConfig): PlacedTile[] {
  // Double-resolution tiles hold 512 px of detail, so one zoom level lower
  // stays sharp and keeps street names large enough to read on a phone.
  const hasDoubleResolution = layer.url.includes('{r}');
  const tileZoom  = Math.max(0, Math.round(frame.zoom) - (hasDoubleResolution ? 1 : 0));
  const tileSize  = worldSizeAt(frame.zoom - tileZoom);
  const tilesAcrossWorld = 2 ** tileZoom;

  const firstRow = Math.max(0, Math.floor(frame.top / tileSize));
  const lastRow  = Math.min(tilesAcrossWorld - 1, Math.floor((frame.top + VIDEO_HEIGHT) / tileSize));
  const firstColumn = Math.floor(frame.left / tileSize);
  const lastColumn  = Math.floor((frame.left + VIDEO_WIDTH) / tileSize);

  const tiles: PlacedTile[] = [];
  for (let row = firstRow; row <= lastRow; row++) {
    for (let column = firstColumn; column <= lastColumn; column++) {
      // Columns wrap at the antimeridian; rows do not.
      const wrappedColumn = ((column % tilesAcrossWorld) + tilesAcrossWorld) % tilesAcrossWorld;
      tiles.push({
        url: tileUrl(layer.url, tileZoom, wrappedColumn, row),
        x: column * tileSize - frame.left,
        y: row * tileSize - frame.top,
        size: tileSize,
      });
    }
  }
  return tiles;
}

function tileUrl(template: string, zoom: number, column: number, row: number): string {
  return template
    .replace('{s}', TILE_SUBDOMAINS[(column + row) % TILE_SUBDOMAINS.length]!)
    .replace('{z}', String(zoom))
    .replace('{x}', String(column))
    .replace('{y}', String(row))
    .replace('{r}', '@2x');
}

function worldSizeAt(zoom: number): number {
  return BASE_TILE_SIZE * 2 ** zoom;
}

// projectToUnitSquare maps the whole world to 0–1 on both axes, y pointing south.
function projectToUnitSquare({ lat, lon }: Coord): Point {
  const latRadians = lat * Math.PI / 180;
  return {
    x: (lon + 180) / 360,
    y: (1 - Math.asinh(Math.tan(latRadians)) / Math.PI) / 2,
  };
}
