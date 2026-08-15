import { describe, expect, it } from 'vitest';

import { isTransientAuthError } from './auth';

describe('isTransientAuthError', () => {
  it('treats a network failure as transient', () => {
    expect(isTransientAuthError({ name: 'AuthRetryableFetchError' })).toBe(true);
    expect(isTransientAuthError({ name: 'AuthRetryableFetchError', status: 0 })).toBe(true);
  });

  it('treats an unknown status as transient', () => {
    expect(isTransientAuthError({ name: 'AuthApiError' })).toBe(true);
    expect(isTransientAuthError({})).toBe(true);
  });

  it('treats 5xx responses from the Auth server as transient', () => {
    expect(isTransientAuthError({ name: 'AuthApiError', status: 500 })).toBe(true);
    expect(isTransientAuthError({ status: 502 })).toBe(true);
  });

  it('treats a 4xx verdict as a real rejection', () => {
    expect(isTransientAuthError({ name: 'AuthInvalidJwtError', status: 401 })).toBe(false);
    expect(isTransientAuthError({ status: 400 })).toBe(false);
    expect(isTransientAuthError({ status: 403 })).toBe(false);
  });
});
