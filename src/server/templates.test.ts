import { describe, expect, it } from 'vitest';

import { getAiTemplate, listAiTemplates } from './templates';

describe('ai template catalog', () => {
  it('discovers the bundled markdown templates', () => {
    const templates = listAiTemplates();
    expect(templates.length).toBeGreaterThan(0);
    expect(templates.some((t) => t.id === 'formal')).toBe(true);
    const formal = templates.find((t) => t.id === 'formal');
    expect(formal?.content).toContain('Meeting Minutes Generation Template');
  });

  it('returns null for unknown ids', () => {
    expect(getAiTemplate('does-not-exist')).toBeNull();
  });

  it('resolves an id to its content', () => {
    const formal = getAiTemplate('formal');
    expect(formal).not.toBeNull();
    expect(formal!.content).toContain('ACTION ITEMS');
  });
});
