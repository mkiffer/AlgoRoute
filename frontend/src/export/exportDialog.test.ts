// Tests for: export/exportDialog.ts — the export dialog's states and controls.
// Drawing, encoding and downloading are injected, so no canvas is needed.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExportDialog, EXPORT_DIALOG_HTML, type ExportDialogServices } from './exportDialog';
import type { RouteResponse } from '../types';

const ROUTE: RouteResponse = {
  algorithm: 'astar', distance_meters: 1000, path: [], visited_nodes: [],
  origin_coord: { lat: 0, lon: 0 }, destination_coord: { lat: 0, lon: 0 },
};
const REQUEST = {
  route: ROUTE,
  originAddress: '12 Glenhuntly Rd, Elsternwick',
  destinationAddress: '9 Chapel St, South Yarra',
  mapStyle: 'dark' as const,
};

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusText = () => element('export-status').textContent;
const startButton = () => element<HTMLButtonElement>('export-start-button');

function setup(overrides: Partial<ExportDialogServices> = {}) {
  const drawFrame = vi.fn();
  const services = {
    isSupported:     vi.fn().mockResolvedValue(true),
    prepareRenderer: vi.fn().mockResolvedValue({ drawFrame }),
    createEncoder:   vi.fn().mockResolvedValue({
      fileExtension: 'mp4',
      addFrame: vi.fn().mockResolvedValue(undefined),
      finish:   vi.fn().mockResolvedValue(new Blob(['video'])),
      cancel:   vi.fn().mockResolvedValue(undefined),
    }),
    downloadFile: vi.fn(),
    ...overrides,
  };
  return { dialog: new ExportDialog(services), services, drawFrame };
}

beforeEach(() => {
  document.body.innerHTML = EXPORT_DIALOG_HTML;
  // jsdom does not implement modal dialogs.
  const dialog = element<HTMLDialogElement>('export-dialog');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event('close')); };
});

describe('ExportDialog', () => {
  it('pre-fills suburbs, never street addresses', async () => {
    await setup().dialog.open(REQUEST);

    expect(element<HTMLInputElement>('export-origin-label').value).toBe('Elsternwick');
    expect(element<HTMLInputElement>('export-destination-label').value).toBe('South Yarra');
    expect(startButton().disabled, 'export is available once the preview is ready').toBe(false);
  });

  it('explains when the browser cannot create MP4 files', async () => {
    await setup({ isSupported: vi.fn().mockResolvedValue(false) }).dialog.open(REQUEST);

    expect(startButton().disabled).toBe(true);
    expect(statusText()).toContain("can't create MP4");
  });

  it('shows why the preview could not be prepared', async () => {
    await setup({ prepareRenderer: vi.fn().mockRejectedValue(new Error('Could not load the map.')) })
      .dialog.open(REQUEST);

    expect(startButton().disabled).toBe(true);
    expect(statusText()).toBe('Could not load the map.');
  });

  it('exports with the chosen length and edited labels', async () => {
    const { dialog, services, drawFrame } = setup();
    await dialog.open(REQUEST);
    element<HTMLSelectElement>('export-length-select').value = '10';
    element<HTMLInputElement>('export-origin-label').value = 'Home';
    drawFrame.mockClear();

    startButton().click();
    await vi.waitFor(() => expect(services.downloadFile).toHaveBeenCalled());

    expect(drawFrame.mock.calls[0]![0].totalSeconds, 'the timeline uses the chosen length').toBe(10);
    expect(drawFrame.mock.calls[0]![2]).toEqual({ origin: 'Home', destination: 'South Yarra' });
    // Places are left out of the file name because it is easily shared unnoticed.
    expect(services.downloadFile).toHaveBeenCalledWith(expect.any(Blob), 'algoroute-astar-10s.mp4');
    expect(startButton().disabled, 'another export can be started').toBe(false);
  });

  it('cancels a running export without downloading anything', async () => {
    const { dialog, services } = setup();
    await dialog.open(REQUEST);

    startButton().click();
    await vi.waitFor(() => expect(services.createEncoder).toHaveBeenCalled());
    element('export-cancel-button').click();

    await vi.waitFor(() => expect(statusText()).toBe('Export cancelled.'));
    expect(services.downloadFile).not.toHaveBeenCalled();
    expect(element<HTMLDialogElement>('export-dialog').open, 'the dialog stays open to try again').toBe(true);
  });

  it('ignores a map that finishes loading after the dialog was closed', async () => {
    let finishLoading!: (renderer: { drawFrame: () => void }) => void;
    const { dialog } = setup({ prepareRenderer: vi.fn(() => new Promise<never>(resolve => { finishLoading = resolve as never; })) });
    const opening = dialog.open(REQUEST);
    await vi.waitFor(() => expect(finishLoading).toBeDefined());

    element('export-cancel-button').click();
    finishLoading({ drawFrame: vi.fn() });
    await opening;

    expect(startButton().disabled, 'a closed dialog must not become ready').toBe(true);
  });

  describe('when closed during an export and reopened for another route', () => {
    const OTHER_REQUEST = { ...REQUEST, originAddress: '1 High St, Kew' };

    // The old export stays suspended until its frame is encoded, as it would
    // in a browser whose encoder is busy.
    async function closeDuringExport(overrides: Partial<ExportDialogServices> = {}) {
      let finishOldFrame!: () => void;
      const oldEncoder = {
        fileExtension: 'mp4',
        addFrame: vi.fn(() => new Promise<void>(resolve => { finishOldFrame = resolve; })),
        finish:   vi.fn(),
        cancel:   vi.fn().mockResolvedValue(undefined),
      };
      const newEncoder = { ...oldEncoder, addFrame: vi.fn(), finish: vi.fn().mockResolvedValue(new Blob(['video'])) };
      const createEncoder = vi.fn().mockResolvedValue(newEncoder).mockResolvedValueOnce(oldEncoder);
      const { dialog, services } = setup({ createEncoder, ...overrides });
      await dialog.open(REQUEST);
      startButton().click();
      await vi.waitFor(() => expect(oldEncoder.addFrame).toHaveBeenCalled());
      element<HTMLDialogElement>('export-dialog').close();

      const endOldExport = async () => {
        finishOldFrame();
        await vi.waitFor(() => expect(oldEncoder.cancel).toHaveBeenCalled());
        await new Promise(resolve => setTimeout(resolve));
      };
      return { dialog, services, endOldExport };
    }

    it('keeps Export disabled in an unsupported browser after the old export ends', async () => {
      const isSupported = vi.fn().mockResolvedValue(false).mockResolvedValueOnce(true);
      const { dialog, endOldExport } = await closeDuringExport({ isSupported });
      await dialog.open(OTHER_REQUEST);

      await endOldExport();

      expect(startButton().disabled).toBe(true);
    });

    it('can export the new route before the old export has ended', async () => {
      const { dialog, services } = await closeDuringExport();
      await dialog.open(OTHER_REQUEST);

      expect(element('export-cancel-button').textContent, 'nothing is exporting now').toBe('Close');
      startButton().click();

      await vi.waitFor(() => expect(services.downloadFile).toHaveBeenCalledOnce());
    });

    // Browsers send 'close' with the next painted frame, which can come after
    // the dialog has been reopened when the page is busy encoding.
    it('is not affected by a close event that arrives after reopening', async () => {
      const dialogElement = element<HTMLDialogElement>('export-dialog');
      dialogElement.close = () => { dialogElement.open = false; };
      const { dialog, services } = await closeDuringExport();
      const reopening = dialog.open(OTHER_REQUEST);
      dialogElement.dispatchEvent(new Event('close'));
      await reopening;

      expect(element('export-cancel-button').textContent).toBe('Close');
      startButton().click();

      await vi.waitFor(() => expect(services.downloadFile).toHaveBeenCalledOnce());
    });
  });
});
