/** Plane HTML to display text; callers render the result as text, never as markup. */
export function plain(html?: string | null): string {
  const named: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
  return (html ?? "").replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(?:br\b|\/(?:p|li|div|h[1-6])\b)[^>]*>/gi, "\n")
    .replace(/<\/?[a-z](?:[^<>"']|"[^"]*"|'[^']*')*>/gi, "")
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
      if (!name.startsWith("#")) return Object.hasOwn(named, name) ? named[name] : entity;
      const hex = name[1]?.toLowerCase() === "x", code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\uFFFD";
    }).trim();
}
