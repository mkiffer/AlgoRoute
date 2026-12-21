// overlays.ts — the text drawn over the map in exported videos.
// Positions sit inside CONTENT_INSETS' top and bottom bands, clear of the
// controls that social apps place at the very edges of vertical videos.

import type { Algorithm } from '../types';
import { ALGORITHM_COLOUR, ALGORITHM_NAME } from '../config';
import { VIDEO_HEIGHT, VIDEO_WIDTH } from './framing';

export interface VideoLabels { origin: string; destination: string }

export interface OverlayContent {
  algorithm:      Algorithm;
  labels:         VideoLabels;
  exploredCount:  number;
  distanceMeters: number | null; // null until the route starts drawing
  attribution:    string;
}

interface TextStyle { font: string; colour: string }

const TEXT_LEFT      = 80;
const MAX_TEXT_WIDTH = VIDEO_WIDTH - TEXT_LEFT * 2;
const BASELINE = { branding: 230, algorithm: 325, places: 395, headline: 1480, caption: 1535, attribution: 1590 };
const TOP_SHADE_HEIGHT    = 520;
const BOTTOM_SHADE_HEIGHT = 640;
const SHADE_COLOUR        = 'rgba(9, 9, 11, 0.88)';
const TRANSPARENT_SHADE   = 'rgba(9, 9, 11, 0)';

const STYLE = {
  branding:    { font: '600 34px ui-monospace, monospace', colour: '#d4d4d8' },
  places:      { font: '500 44px system-ui, sans-serif', colour: '#f4f4f5' },
  headline:    { font: '700 96px system-ui, sans-serif', colour: '#ffffff' },
  caption:     { font: '500 40px system-ui, sans-serif', colour: '#d4d4d8' },
  attribution: { font: '400 26px system-ui, sans-serif', colour: '#d4d4d8' },
} satisfies Record<string, TextStyle>;
const ALGORITHM_FONT = '700 80px system-ui, sans-serif';

export function drawOverlays(context: CanvasRenderingContext2D, content: OverlayContent): void {
  const { algorithm, labels, exploredCount, distanceMeters, attribution } = content;
  context.globalAlpha = 1;
  drawEdgeShade(context, 0, TOP_SHADE_HEIGHT);
  drawEdgeShade(context, VIDEO_HEIGHT, VIDEO_HEIGHT - BOTTOM_SHADE_HEIGHT);

  drawText(context, 'ALGOROUTE', BASELINE.branding, STYLE.branding);
  drawText(context, ALGORITHM_NAME[algorithm], BASELINE.algorithm,
    { font: ALGORITHM_FONT, colour: ALGORITHM_COLOUR[algorithm] });

  const places = [labels.origin.trim(), labels.destination.trim()].filter(Boolean).join(' → ');
  if (places !== '') drawText(context, places, BASELINE.places, STYLE.places);

  const count = exploredCount.toLocaleString('en');
  const routeIsVisible = distanceMeters !== null;
  drawText(context, routeIsVisible ? formatKilometres(distanceMeters) : count, BASELINE.headline, STYLE.headline);
  drawText(context, routeIsVisible ? `${count} nodes explored` : 'nodes explored', BASELINE.caption, STYLE.caption);
  drawText(context, attribution, BASELINE.attribution, STYLE.attribution);
}

function formatKilometres(meters: number): string {
  return `${(meters / 1000).toFixed(2)} km`;
}

// drawEdgeShade darkens the map from an edge inwards, keeping white text
// readable on the light map styles too.
function drawEdgeShade(context: CanvasRenderingContext2D, edgeY: number, innerY: number): void {
  const gradient = context.createLinearGradient(0, edgeY, 0, innerY);
  gradient.addColorStop(0, SHADE_COLOUR);
  gradient.addColorStop(0.55, SHADE_COLOUR);
  gradient.addColorStop(1, TRANSPARENT_SHADE);
  context.fillStyle = gradient;
  context.fillRect(0, Math.min(edgeY, innerY), VIDEO_WIDTH, Math.abs(innerY - edgeY));
}

function drawText(context: CanvasRenderingContext2D, text: string, baseline: number, style: TextStyle): void {
  context.font = style.font;
  context.fillStyle = style.colour;
  context.fillText(shortenToFit(context, text), TEXT_LEFT, baseline);
}

function shortenToFit(context: CanvasRenderingContext2D, text: string): string {
  if (context.measureText(text).width <= MAX_TEXT_WIDTH) return text;
  let shortened = text;
  while (shortened !== '' && context.measureText(shortened + '…').width > MAX_TEXT_WIDTH) {
    shortened = shortened.slice(0, -1);
  }
  return shortened.trimEnd() + '…';
}
