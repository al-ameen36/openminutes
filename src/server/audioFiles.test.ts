import { describe, expect, it } from 'vitest';

import { validateAudioContent } from './audioFiles';

const FIXTURES = new URL('fixtures/', import.meta.url);

describe('validateAudioContent', () => {
  it('accepts a real audio fixture by magic bytes', async () => {
    const file = new URL('sine-3s.ogg', FIXTURES);
    expect(await validateAudioContent(file.pathname)).toBeNull();
  });

  it('rejects a file that is not audio', async () => {
    const file = new URL('audioFiles.test.ts', import.meta.url);
    const res = await validateAudioContent(file.pathname);
    expect(res?.status).toBe(415);
    expect((await res!.json()) as { error: { code: string } }).toMatchObject({
      error: { code: 'unsupported_content' },
    });
  });

  it('rejects a file that cannot be read', async () => {
    const res = await validateAudioContent('/no/such/file.ogg');
    expect(res?.status).toBe(500);
    expect((await res!.json()) as { error: { code: string } }).toMatchObject({
      error: { code: 'scan_failed' },
    });
  });
});
