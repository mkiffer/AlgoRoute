// frameRenderer.ts — draws any moment of the route animation onto a canvas.
// The dialog preview and the encoder share this class, so what the user sees
// is exactly what they export.

import type { Algorithm, Coord, RouteResponse } from '../types';
import { ALGORITHM_COLOUR, ALGORITHM_STYLE, ENDPOINT_COLOUR, TRAVERSAL_STYLE, tendrilAppearance } from '../config';
import { nearestInWindow, retreatDistance, squaredDist } from '../traversal';
import { fitFrame, projectToFrame, VIDEO_HEIGHT, VIDEO_WIDTH, type Frame, type Point } from './framing';
import { drawOverlays, type VideoLabels } from './overlays';
import { timelineStateAt, type Timeline } from './timeline';

export type { VideoLabels };

// The video is viewed on phones at well under half its pixel width, so the
// live map's CSS-pixel sizes are enlarged to look the same there.
const DRAWING_SCALE = 2;
const FULL_CIRCLE = Math.PI * 2;
const ENDPOINT_RADIUS = 9;
const ENDPOINT_BORDER = 3;
// Share of the retreat by which neighbouring nodes may differ, so they scatter.
const RETREAT_JITTER = 0.15;

export interface FrameRendererOptions {
  output:           CanvasRenderingContext2D;
  explorationLayer: CanvasRenderingContext2D;
  background:       CanvasImageSource;
  route:            RouteResponse;
  attribution:      string;
}

interface ExploredNode {
  position:         Point;
  parent:           Point | null;
  glow:             number | undefined;
  // The retreat progress (0–1) at which this node disappears.
  retreatThreshold: number;
}

// routeCoords lists everything the frame must contain.
export function routeCoords(route: RouteResponse): Coord[] {
  return [...route.visited_nodes, ...route.path, route.origin_coord, route.destination_coord];
}

export class RouteFrameRenderer {
  private readonly algorithm:     Algorithm;
  private readonly exploredNodes: ExploredNode[];
  private readonly routePoints:   Point[];
  private readonly origin:        Point;
  private readonly destination:   Point;

  // How many nodes the retained exploration layer currently shows. Keeping
  // them drawn between frames avoids repainting every node on every frame.
  private retainedNodeCount = 0;

  constructor(private readonly options: FrameRendererOptions) {
    const { route } = options;
    const frame = fitFrame(routeCoords(route));
    this.algorithm     = route.algorithm as Algorithm;
    this.exploredNodes = layOutExploredNodes(route, frame);
    this.routePoints   = route.path.map(node => projectToFrame(node, frame));
    this.origin        = projectToFrame(route.origin_coord, frame);
    this.destination   = projectToFrame(route.destination_coord, frame);
  }

  drawFrame(timeline: Timeline, seconds: number, labels: VideoLabels): void {
    const { output, background, explorationLayer, route, attribution } = this.options;
    const state = timelineStateAt(timeline, seconds);

    if (state.retreatProgress > 0) this.redrawRetreatingNodes(state.retreatProgress);
    else this.growExplorationTo(state.exploredCount);

    output.drawImage(background, 0, 0);
    output.drawImage(explorationLayer.canvas, 0, 0);
    this.drawRoute(state.routeProgress);
    this.drawEndpoint(this.origin, ENDPOINT_COLOUR.origin);
    this.drawEndpoint(this.destination, ENDPOINT_COLOUR.destination);
    drawOverlays(output, {
      algorithm:      this.algorithm,
      labels,
      exploredCount:  state.exploredCount,
      distanceMeters: state.routeProgress > 0 ? route.distance_meters : null,
      attribution,
    });
  }

  private growExplorationTo(exploredCount: number): void {
    if (exploredCount < this.retainedNodeCount) this.clearExplorationLayer();
    for (let i = this.retainedNodeCount; i < exploredCount; i++) {
      this.drawExploredNode(this.exploredNodes[i]!);
    }
    this.retainedNodeCount = exploredCount;
  }

  private redrawRetreatingNodes(retreatProgress: number): void {
    this.clearExplorationLayer();
    for (const node of this.exploredNodes) {
      if (node.retreatThreshold > retreatProgress) this.drawExploredNode(node);
    }
    // The layer no longer holds a simple prefix of the nodes, so any later
    // exploration frame must rebuild it from scratch.
    this.retainedNodeCount = Infinity;
  }

  private clearExplorationLayer(): void {
    this.options.explorationLayer.clearRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
    this.retainedNodeCount = 0;
  }

  private drawExploredNode({ position, parent, glow }: ExploredNode): void {
    const layer = this.options.explorationLayer;
    layer.fillStyle = layer.strokeStyle = ALGORITHM_COLOUR[this.algorithm];

    if (ALGORITHM_STYLE[this.algorithm] === 'dots') {
      fillDot(layer, position, TRAVERSAL_STYLE.dotRadius, TRAVERSAL_STYLE.dotOpacity);
      return;
    }
    if (parent === null) {
      fillDot(layer, position, TRAVERSAL_STYLE.seedRadius, TRAVERSAL_STYLE.seedOpacity);
      return;
    }
    const { lineOpacity, dotOpacity, dotRadius } = tendrilAppearance(glow);
    layer.globalAlpha = lineOpacity;
    layer.lineWidth   = TRAVERSAL_STYLE.tendrilWidth * DRAWING_SCALE;
    layer.beginPath();
    layer.moveTo(parent.x, parent.y);
    layer.lineTo(position.x, position.y);
    layer.stroke();
    fillDot(layer, position, dotRadius, dotOpacity);
  }

  private drawRoute(progress: number): void {
    const points = truncatePath(this.routePoints, progress);
    if (points.length < 2) return;

    const { output } = this.options;
    output.globalAlpha = TRAVERSAL_STYLE.routeOpacity;
    output.strokeStyle = ALGORITHM_COLOUR[this.algorithm];
    output.lineWidth   = TRAVERSAL_STYLE.routeWidth * DRAWING_SCALE;
    output.lineCap = output.lineJoin = 'round';
    output.beginPath();
    output.moveTo(points[0]!.x, points[0]!.y);
    for (const point of points.slice(1)) output.lineTo(point.x, point.y);
    output.stroke();
    output.globalAlpha = 1;
  }

  private drawEndpoint(position: Point, colour: string): void {
    const { output } = this.options;
    output.fillStyle = '#fff';
    fillDot(output, position, ENDPOINT_RADIUS, 1);
    output.fillStyle = colour;
    fillDot(output, position, ENDPOINT_RADIUS - ENDPOINT_BORDER, 1);
  }
}

function fillDot(context: CanvasRenderingContext2D, { x, y }: Point, radius: number, opacity: number): void {
  context.globalAlpha = opacity;
  context.beginPath();
  context.arc(x, y, radius * DRAWING_SCALE, 0, FULL_CIRCLE);
  context.fill();
}

function layOutExploredNodes(route: RouteResponse, frame: Frame): ExploredNode[] {
  const { visited_nodes: visited, origin_coord: origin, destination_coord: dest } = route;
  const algorithm    = route.algorithm as Algorithm;
  const growsTendrils = ALGORITHM_STYLE[algorithm] === 'tendrils';
  const largestOf = (measure: (coord: Coord) => number) =>
    visited.reduce((largest, coord) => Math.max(largest, measure(coord)), 0);

  const distanceFromRetreatAxis = (coord: Coord) => retreatDistance(coord, { algorithm, origin, dest });
  const maxRetreatDistance = largestOf(distanceFromRetreatAxis);
  const maxDestDistance    = largestOf(coord => squaredDist(coord, dest));

  const placed: Coord[] = [];
  return visited.map((coord, index) => {
    const parent = growsTendrils ? nearestInWindow(coord, placed) : null;
    placed.push(coord);
    const nearness = maxRetreatDistance > 0 ? 1 - distanceFromRetreatAxis(coord) / maxRetreatDistance : 1;
    return {
      position: projectToFrame(coord, frame),
      parent:   parent && projectToFrame(parent, frame),
      glow:     maxDestDistance > 0 ? 1 - squaredDist(coord, dest) / maxDestDistance : undefined,
      retreatThreshold: Math.min(1, nearness + RETREAT_JITTER * repeatableNoise(index)),
    };
  });
}

// repeatableNoise returns a scattered value in -1..1 that is the same every
// time; Math.random() would make the exported retreat differ from the preview.
function repeatableNoise(index: number): number {
  const scattered = Math.sin(index * 12.9898) * 43758.5453;
  return (scattered - Math.floor(scattered)) * 2 - 1;
}

// truncatePath cuts the path at a share of its length, splitting the last
// segment so that long straight roads still draw smoothly.
function truncatePath(points: Point[], progress: number): Point[] {
  if (progress <= 0) return [];
  if (progress >= 1) return points;

  const segmentLengths = points.slice(1).map((point, i) => Math.hypot(point.x - points[i]!.x, point.y - points[i]!.y));
  let remaining = progress * segmentLengths.reduce((total, length) => total + length, 0);
  const visible = points.slice(0, 1);
  for (const [i, length] of segmentLengths.entries()) {
    const start = points[i]!;
    const end   = points[i + 1]!;
    if (length > remaining) {
      const share = remaining / length;
      visible.push({ x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share });
      break;
    }
    visible.push(end);
    remaining -= length;
  }
  return visible;
}
