import { describe, expect, it, vi } from 'vitest';
import { buildSnapshotFilename, uploadSnapshotToDrive } from './driveSnapshotClient';

describe('driveSnapshotClient', () => {
  it('builds safe timestamped JPEG filenames for student snapshots', () => {
    const name = buildSnapshotFilename('김하늘 / 3반', '2026-12-10T01:05:30.000Z');
    expect(name).toMatch(/^김하늘_3반_\d{8}_\d{6}\.jpg$/);
  });

  it('posts snapshot payload as text/plain and handles success/failure gracefully', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, fileId: 'file-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const okRes = await uploadSnapshotToDrive('https://script.google.com/macros/s/test/exec', {
      eventId: 'reading-2026',
      studentName: '김하늘',
      sessionId: 'R-1',
      status: 'READING',
      capturedAt: '2026-12-10T01:05:30.000Z',
      imageBase64: 'AAAA',
    });

    expect(okRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const missingUrl = await uploadSnapshotToDrive('', {
      eventId: 'reading-2026',
      studentName: '김하늘',
      sessionId: 'R-1',
      status: 'READING',
      capturedAt: '2026-12-10T01:05:30.000Z',
      imageBase64: 'AAAA',
    });
    expect(missingUrl.ok).toBe(false);

    vi.unstubAllGlobals();
  });
});
