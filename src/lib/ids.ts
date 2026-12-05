/**
 * Provider ids are namespaced with a colon (`spotify:3HI…`, `audius:DOPRl`).
 * Some static hosts (GitHub Pages' CDN included) refuse paths containing
 * `%3A`, so routes use `~` instead and translate back at the boundary.
 */
export function toPathId(id: string): string {
  return id.replace(/:/g, '~');
}

export function fromPathId(value: string): string {
  return value.replace(/~/g, ':');
}
