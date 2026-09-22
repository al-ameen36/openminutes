import { describe, expect, it } from 'vitest';

import { oauthRedirectTarget, safeLocalNext } from './next';

const ORIGIN = 'https://app.openminutes.com';

describe('oauthRedirectTarget', () => {
  it('returns the /sign-in page, not the bare origin', () => {
    expect(oauthRedirectTarget(null, ORIGIN)).toBe('https://app.openminutes.com/sign-in');
  });

  it('carries a valid next target', () => {
    expect(oauthRedirectTarget('/workspaces', ORIGIN)).toBe(
      'https://app.openminutes.com/sign-in?next=%2Fworkspaces',
    );
  });

  it('keeps the search string of next', () => {
    expect(oauthRedirectTarget('/workspace/job-1?tab=minutes', ORIGIN)).toBe(
      'https://app.openminutes.com/sign-in?next=%2Fworkspace%2Fjob-1%3Ftab%3Dminutes',
    );
  });

  it('never embeds an unsafe or root next value', () => {
    expect(oauthRedirectTarget('https://evil.com', ORIGIN)).toBe(
      'https://app.openminutes.com/sign-in',
    );
    expect(oauthRedirectTarget('/', ORIGIN)).toBe('https://app.openminutes.com/sign-in');
  });
});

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
