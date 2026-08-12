/**
 * Minutes generation templates. Templates are plain Markdown files bundled at
 * build time (via `import.meta.glob`), so adding a `*.md` file here makes it
 * available to the LLM prompt without touching code.
 */

const templates = import.meta.glob('./*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>

export type GeneratableTemplate = {
  id: string
  content: string
}

const idFromPath = (path: string): string =>
  path.replace(/^\.\//, '').replace(/\.md$/, '')

/** Templates available for LLM-based minutes generation. */
export function listAiTemplates(): GeneratableTemplate[] {
  return Object.entries(templates).map(([path, content]) => ({
    id: idFromPath(path),
    content,
  }))
}

/** Returns the template body for a template id, or null when unknown. */
export function getAiTemplate(id: string): GeneratableTemplate | null {
  const entry = Object.entries(templates).find(
    ([path]) => idFromPath(path) === id,
  )
  return entry ? { id, content: entry[1] } : null
}