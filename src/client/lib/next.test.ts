import { describe, expect, it } from 'vitest';

import { safeLocalNext } from './next';

const ORIGIN = 'https://app.openminutes.com';

describe('safeLocalNext', () => {
  it('accepts a same-origin local path', () => {
    expect(safeLocalNext('/workspace/job-1', ORIGIN)).toBe('/workspace/job-1');
  });

  it('keeps the search string', () => {
    expect(safeLocalNext('/billing?status=successful', ORIGIN)).toBe('/billing?status=successful');
  });

  it('rejects a protocol-relative external redirect', () => {
    expect(safeLocalNext('//evil.com', ORIGIN)).toBeNull();
  });

  it('rejects a backslash variant browsers normalize to a host', () => {
    expect(safeLocalNext('/\\evil.com', ORIGIN)).toBeNull();
  });

  it('rejects an absolute external URL', () => {
    expect(safeLocalNext('https://evil.com', ORIGIN)).toBeNull();
  });

  it('rejects a root or sign-in path', () => {
    expect(safeLocalNext('/', ORIGIN)).toBeNull();
    expect(safeLocalNext('/sign-in', ORIGIN)).toBeNull();
    expect(safeLocalNext('/sign-in?next=/', ORIGIN)).toBeNull();
  });

  it('rejects non-strings', () => {
    expect(safeLocalNext(null, ORIGIN)).toBeNull();
    expect(safeLocalNext(undefined, ORIGIN)).toBeNull();
    expect(safeLocalNext(42, ORIGIN)).toBeNull();
  });
});
