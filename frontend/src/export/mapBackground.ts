// mapBackground.ts — composes map tiles into the video's static backdrop.

import type { TileLayerConfig } from '../config';
import { tilesCoveringFrame, type Frame } from './framing';

export type ImageLoader = (url: string) => Promise<CanvasImageSource>;

export async function drawMapBackground(
  context:   CanvasRenderingContext2D,
  frame:     Frame,
  layer:     TileLayerConfig,
  loadImage: ImageLoader = loadCrossOriginImage,
): Promise<void> {
  try {
    await Promise.all(tilesCoveringFrame(frame, layer).map(async ({ url, x, y, size }) => {
      const image = await loadImage(url);
      // Tiles scale to fractional sizes. Snapping both edges to whole pixels
      // prevents hairline seams between neighbours.
      const left = Math.round(x);
      const top  = Math.round(y);
      context.drawImage(image, left, top, Math.round(x + size) - left, Math.round(y + size) - top);
    }));
  } catch (cause) {
    throw new Error('Could not load the map. Check your connection and try again.', { cause });
  }
}

// attributionText converts a provider's HTML credit to plain text. The credit
// must stay visible in the video: it is a condition of using the map data.
export function attributionText(layer: TileLayerConfig): string {
  return new DOMParser().parseFromString(layer.attribution, 'text/html').body.textContent ?? '';
}

async function loadCrossOriginImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  // Without CORS the canvas becomes tainted and its frames cannot be encoded.
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}
