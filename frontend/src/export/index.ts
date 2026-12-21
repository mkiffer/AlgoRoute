// index.ts — assembles the export feature from its browser-backed parts.

import { TILE_LAYERS } from '../config';
import { EXPORT_DIALOG_HTML, ExportDialog, type ExportRequest } from './exportDialog';
import { RouteFrameRenderer, routeCoords } from './frameRenderer';
import { fitFrame, VIDEO_HEIGHT, VIDEO_WIDTH } from './framing';
import { attributionText, drawMapBackground } from './mapBackground';
import { createMp4Encoder, isMp4ExportSupported } from './mp4Encoder';

// Browsers start reading a download after the click returns, so its URL must
// outlive the click.
const DOWNLOAD_URL_LIFETIME_MS = 60_000;

export function createExportDialog(): ExportDialog {
  document.body.insertAdjacentHTML('beforeend', EXPORT_DIALOG_HTML);
  return new ExportDialog({
    isSupported:   isMp4ExportSupported,
    createEncoder: createMp4Encoder,
    prepareRenderer,
    downloadFile,
  });
}

async function prepareRenderer(canvas: HTMLCanvasElement, request: ExportRequest): Promise<RouteFrameRenderer> {
  const { route, mapStyle } = request;
  const tileLayer  = TILE_LAYERS[mapStyle];
  const background = createLayer();
  await drawMapBackground(background, fitFrame(routeCoords(route)), tileLayer);
  return new RouteFrameRenderer({
    output:           get2dContext(canvas),
    explorationLayer: createLayer(),
    background:       background.canvas,
    route,
    attribution:      attributionText(tileLayer),
  });
}

function createLayer(): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width  = VIDEO_WIDTH;
  canvas.height = VIDEO_HEIGHT;
  return get2dContext(canvas);
}

function get2dContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('This browser could not create a drawing canvas.');
  return context;
}

function downloadFile(file: Blob, fileName: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), DOWNLOAD_URL_LIFETIME_MS);
}
