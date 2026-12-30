import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { createMemoryFsAdapter } from '../src/storage/platform-fs';

afterEach(() => {
  cleanup();
});

describe('Lumina Folio App Integration Flow', () => {
  it('renders Liquid Glass darkroom gallery, triggers confetti + feeling popup on raw import, writes to 3D backside, and respects autoPopup toggle', async () => {
    const fs = createMemoryFsAdapter();
    render(
      <App
        fsOverride={fs}
        previewOverride={async () => ({
          thumbBytes: new Uint8Array([1, 2, 3]),
          width: 1200,
          height: 800,
          palette: ['#f59e0b', '#38bdf8', '#0f172a'],
        })}
      />
    );

    expect(await screen.findByText('流光影集')).toBeTruthy();

    const fileInput = document.querySelector('input[data-testid="raw-photo-input"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const rawBytes = new Uint8Array([11, 22, 33, 44, 55]);
    const rawFile = new File([rawBytes], 'sunset_peak.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [rawFile] } });

    expect(await screen.findByTestId('confetti-ritual')).toBeTruthy();
    const textarea = await screen.findByPlaceholderText(/写下按下快门那一刻的感受/);
    fireEvent.change(textarea, { target: { value: '冷噶错日照金山微光' } });
    fireEvent.click(screen.getByText('镌刻到背面'));

    await waitFor(() => {
      expect(screen.queryByPlaceholderText(/写下按下快门那一刻的感受/)).toBeNull();
    });

    const snap = await fs.readJson<any>('metadata/library.json');
    expect(snap.photos).toHaveLength(1);
    expect(snap.photos[0].backNote.content).toBe('冷噶错日照金山微光');
    expect(Array.from(await fs.readBinary(snap.photos[0].originalPath))).toEqual([11, 22, 33, 44, 55]);

    // Turn off auto-popup in top-level Settings page, return to Gallery via dock, then import a second photo
    fireEvent.click(screen.getByText('设置'));
    const toggleBtn = await screen.findByLabelText('自动弹出拍摄感受弹窗开关');
    fireEvent.click(toggleBtn);
    fireEvent.click(screen.getByRole('button', { name: '展厅' }));

    const secondFile = new File([new Uint8Array([88, 99])], 'night_rain.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [secondFile] } });

    expect(await screen.findByTestId('confetti-ritual')).toBeTruthy();
    expect(screen.queryByPlaceholderText(/写下按下快门那一刻的感受/)).toBeNull();
  });
});
