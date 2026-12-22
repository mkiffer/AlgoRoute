// exportDialog.ts — the "Export video" dialog: preview, options and progress.
// Not responsible for drawing (frameRenderer.ts) or encoding (mp4Encoder.ts);
// both are injected so the dialog's behaviour can be tested without a canvas.

import type { MapStyle, RouteResponse } from '../types';
import { exportVideo, type FrameEncoder } from './exportVideo';
import type { RouteFrameRenderer, VideoLabels } from './frameRenderer';
import { VIDEO_HEIGHT, VIDEO_WIDTH } from './framing';
import { suggestPlaceLabel } from './placeLabel';
import { createTimeline, type Timeline } from './timeline';

export interface ExportRequest {
  route:              RouteResponse;
  originAddress:      string;
  destinationAddress: string;
  mapStyle:           MapStyle;
}

export type FrameDrawer = Pick<RouteFrameRenderer, 'drawFrame'>;

export interface ExportDialogServices {
  isSupported:     () => Promise<boolean>;
  prepareRenderer: (canvas: HTMLCanvasElement, request: ExportRequest) => Promise<FrameDrawer>;
  createEncoder:   (canvas: HTMLCanvasElement) => Promise<FrameEncoder>;
  downloadFile:    (file: Blob, fileName: string) => void;
}

export const EXPORT_DIALOG_HTML = `
  <dialog id="export-dialog" aria-labelledby="export-title">
    <canvas id="export-preview" width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}"
            role="img" aria-label="Video preview"></canvas>
    <div id="export-options">
      <h2 id="export-title">Export video</h2>
      <label>Length
        <select id="export-length-select">
          <option value="10">10 seconds</option>
          <option value="15" selected>15 seconds</option>
          <option value="30">30 seconds</option>
        </select>
      </label>
      <label>Start label
        <input id="export-origin-label" type="text" maxlength="40" placeholder="Hidden" autocomplete="off" />
      </label>
      <label>End label
        <input id="export-destination-label" type="text" maxlength="40" placeholder="Hidden" autocomplete="off" />
      </label>
      <p class="export-note">Clear a label to hide it. The map still shows where the route starts and ends.</p>
      <progress id="export-progress" max="1" value="0" hidden aria-label="Export progress"></progress>
      <p id="export-status" role="status"></p>
      <button id="export-start-button" type="button">Export MP4</button>
      <button id="export-cancel-button" type="button">Close</button>
    </div>
  </dialog>`;

const MILLISECONDS_PER_SECOND = 1000;

function requireElement<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export class ExportDialog {
  private readonly dialog           = requireElement<HTMLDialogElement>('export-dialog');
  private readonly canvas           = requireElement<HTMLCanvasElement>('export-preview');
  private readonly lengthSelect     = requireElement<HTMLSelectElement>('export-length-select');
  private readonly originLabel      = requireElement<HTMLInputElement>('export-origin-label');
  private readonly destinationLabel = requireElement<HTMLInputElement>('export-destination-label');
  private readonly progressBar      = requireElement<HTMLProgressElement>('export-progress');
  private readonly status           = requireElement<HTMLParagraphElement>('export-status');
  private readonly startButton      = requireElement<HTMLButtonElement>('export-start-button');
  private readonly cancelButton     = requireElement<HTMLButtonElement>('export-cancel-button');

  private request:         ExportRequest | null = null;
  private renderer:        FrameDrawer | null = null;
  private runningExport:   AbortController | null = null;
  private previewFrameId = 0;

  constructor(private readonly services: ExportDialogServices) {
    this.startButton.addEventListener('click', () => void this.runExport());
    this.cancelButton.addEventListener('click', () => this.cancelExportOrClose());
    this.lengthSelect.addEventListener('change', () => this.startPreview());
    // 'close' also fires for the Escape key, so clean-up lives here.
    // It arrives with the next painted frame, by which time the dialog may have
    // been reopened; open() has then already ended the old session.
    this.dialog.addEventListener('close', () => {
      if (!this.dialog.open) this.endSession();
    });
  }

  async open(request: ExportRequest): Promise<void> {
    this.endSession();
    this.request = request;
    this.originLabel.value      = suggestPlaceLabel(request.originAddress);
    this.destinationLabel.value = suggestPlaceLabel(request.destinationAddress);
    this.canvas.getContext?.('2d')?.clearRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
    this.showStatus('Loading map…');
    this.dialog.showModal();

    try {
      const [isSupported, renderer] = await Promise.all([
        this.services.isSupported(),
        this.services.prepareRenderer(this.canvas, request),
      ]);
      // The dialog may have been closed, or reopened for another route.
      if (this.request !== request) return;
      this.renderer = renderer;
      this.startButton.disabled = !isSupported;
      this.showStatus(isSupported ? '' : "This browser can't create MP4 videos. Try a current version of Chrome, Edge or Safari.");
      this.startPreview();
    } catch (error) {
      if (this.request === request) this.showStatus(messageOf(error));
    }
  }

  private async runExport(): Promise<void> {
    const { renderer, request } = this;
    if (renderer === null || request === null || this.runningExport !== null) return;

    const runningExport = new AbortController();
    this.runningExport = runningExport;
    this.stopPreview();
    this.setExporting(true);

    // Read once so the video stays consistent from first frame to last.
    const timeline = this.selectedTimeline(request.route);
    const labels   = this.enteredLabels();
    let outcome: string;
    try {
      const encoder = await this.services.createEncoder(this.canvas);
      const video = await exportVideo({
        encoder,
        timeline,
        drawFrameAt: seconds => renderer.drawFrame(timeline, seconds, labels),
        onProgress:  share => { this.progressBar.value = share; },
        signal:      runningExport.signal,
      });
      const fileName = `algoroute-${request.route.algorithm}-${timeline.totalSeconds}s.${encoder.fileExtension}`;
      this.services.downloadFile(video, fileName);
      outcome = `Downloaded ${fileName}`;
    } catch (error) {
      outcome = runningExport.signal.aborted ? 'Export cancelled.' : `Export failed: ${messageOf(error)}`;
    }

    // The dialog was closed during this export and may already be showing, or
    // exporting, another route. endSession has reset the controls.
    if (this.runningExport !== runningExport) return;
    this.runningExport = null;
    this.setExporting(false);
    this.showStatus(outcome);
    this.startPreview();
  }

  private cancelExportOrClose(): void {
    if (this.runningExport !== null) this.runningExport.abort();
    else this.dialog.close();
  }

  private endSession(): void {
    this.runningExport?.abort();
    this.runningExport = null;
    this.setExporting(false);
    this.startButton.disabled = true;
    this.stopPreview();
    this.request  = null;
    this.renderer = null;
  }

  // startPreview loops the video in real time. Labels are read on every frame
  // so edits appear immediately.
  private startPreview(): void {
    this.stopPreview();
    const { renderer, request } = this;
    if (renderer === null || request === null) return;

    const timeline = this.selectedTimeline(request.route);
    let startedAt: number | null = null;
    const drawNextFrame = (now: number) => {
      startedAt ??= now;
      const elapsedSeconds = (now - startedAt) / MILLISECONDS_PER_SECOND;
      renderer.drawFrame(timeline, elapsedSeconds % timeline.totalSeconds, this.enteredLabels());
      this.previewFrameId = requestAnimationFrame(drawNextFrame);
    };
    this.previewFrameId = requestAnimationFrame(drawNextFrame);
  }

  private stopPreview(): void {
    cancelAnimationFrame(this.previewFrameId);
  }

  private setExporting(isExporting: boolean): void {
    this.startButton.disabled      = isExporting;
    this.lengthSelect.disabled     = isExporting;
    this.originLabel.disabled      = isExporting;
    this.destinationLabel.disabled = isExporting;
    this.progressBar.hidden        = !isExporting;
    this.progressBar.value         = 0;
    this.cancelButton.textContent  = isExporting ? 'Cancel' : 'Close';
    if (isExporting) this.showStatus('Exporting…');
  }

  private selectedTimeline(route: RouteResponse): Timeline {
    return createTimeline(Number(this.lengthSelect.value), route.visited_nodes.length);
  }

  private enteredLabels(): VideoLabels {
    return { origin: this.originLabel.value, destination: this.destinationLabel.value };
  }

  private showStatus(message: string): void {
    this.status.textContent = message;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
