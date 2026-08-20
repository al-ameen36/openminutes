import { describe, expect, it } from 'vitest';

import { capMap } from './capMap';

describe('capMap', () => {
  it('keeps the map under the ceiling, evicting the oldest key', () => {
    const map = new Map([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
    capMap(map, 3);
    expect(map.size).toBe(3);
    expect(map.has('a')).toBe(true);

    map.set('d', 4);
    capMap(map, 3);
    expect(map.size).toBe(3);
    expect(map.has('a')).toBe(false);
    expect(map.has('d')).toBe(true);
  });

  it('evicts one key at a time as entries are added', () => {
    const map = new Map<string, number>();
    for (let i = 0; i < 5; i++) map.set(`k${i}`, i);
    capMap(map, 3);
    // One call drops a single key; it is expected to be called per insert.
    expect(map.size).toBe(4);
    expect(map.has('k0')).toBe(false);
    capMap(map, 3);
    expect(map.has('k1')).toBe(false);
  });

  it('is a no-op when the map is under the ceiling', () => {
    const map = new Map([
      ['a', 1],
      ['b', 2],
    ]);
    capMap(map, 5);
    expect(map.size).toBe(2);
  });

  it('handles an empty map', () => {
    const map = new Map();
    capMap(map, 1);
    expect(map.size).toBe(0);
  });
});
