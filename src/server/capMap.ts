/** Deletes the oldest key once a Map exceeds `max`, keeping it bounded. */
export function capMap<T>(map: Map<string, T>, max: number): void {
  if (map.size <= max) return;
  const oldest = map.keys().next().value;
  if (oldest !== undefined) map.delete(oldest);
}
