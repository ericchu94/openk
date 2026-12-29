/** The results page for a source that is only searched on request. */
export const moreHref = (source: string, query: string) =>
  `/?${new URLSearchParams({ q: query, from: source })}` as const;
