/**
 * Heading slugs for in-page navigation.
 *
 * WHY this is shared rather than computed independently in each place: the
 * sidebar's list comes from the SERVER's parsed `sections`, while the anchor
 * ids are attached to markdown rendered in the BROWSER. Those are two separate
 * passes over the same document, so the only thing that keeps a link pointing
 * at its heading is both sides running identical slug logic in identical
 * document order. Change this and you must change nothing else -- that's the
 * point.
 *
 * KNOWN ASSUMPTION: the server's parser only recognizes ATX headings (`## x`),
 * while the renderer follows full CommonMark. A setext heading (text
 * underlined with === or ---) would therefore be rendered as a heading the
 * sidebar never lists, and because duplicate slugs are numbered by counting in
 * order, that extra heading would shift every later suffix and mis-target
 * links. Verified zero setext and zero closing-hash headings across the corpus
 * when this shipped. If either form ever appears, teach the SERVER parser
 * about it rather than special-casing the client.
 */
export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .trim()
      // Strip markdown emphasis/code marks so `## The **WHY**` and its rendered
      // text produce the same slug.
      .replace(/[`*_~]/g, "")
      .replace(/[^\w\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "section"
  );
}

/**
 * Returns a stateful slugger that suffixes repeats (`-2`, `-3`, ...).
 *
 * Journal entries repeat headings constantly -- several entries have more than
 * one `## Opinion` or `### Misc`. Without disambiguation every duplicate link
 * would jump to the first occurrence. Call the returned function once per
 * heading in document order on both sides.
 */
export function makeSlugger(): (text: string) => string {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = slugify(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n + 1}`;
  };
}

/** Flatten react-markdown children (which may nest inline code/emphasis) to text. */
export function nodeText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (typeof node === "object" && "props" in (node as any)) {
    return nodeText((node as any).props?.children);
  }
  return "";
}
