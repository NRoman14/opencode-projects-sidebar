export const displayPath = (path: string) => path.replace(/\p{Cc}/gu, " ");
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const graphemes = (text: string) => Array.from(segmenter.segment(text), item => item.segment);

/** Display only: never pass this value to the clipboard or filesystem. */
export function abbreviatePath(raw: string, columns: number, measure: (text: string) => number = text => graphemes(text).length) {
  const path = displayPath(raw);
  const width = Math.max(0, Math.floor(columns));
  if (measure(path) <= width) return path;
  if (measure("…") > width) return "";
  const cuts = Array.from(path.matchAll(/[\\/]/g), match => match.index! + 1).filter(index => index < path.length);
  const separator = path.includes("\\") ? "\\" : "/";
  const leafStart = cuts.at(-1) ?? 0;
  const prefixes = cuts.filter(index => index < leafStart);
  let head = prefixes.filter(index => measure(path.slice(0, index)) <= Math.floor(width * 0.4)).at(-1) ?? prefixes[0] ?? 0;
  let tail = leafStart;
  const candidate = () => path.slice(0, head) + "…" + separator + path.slice(tail);
  if (head && head < tail && measure(candidate()) <= width) {
    // Prefer whole parent folders near the final directory.
    for (const start of [...cuts].reverse()) {
      if (start >= tail || start <= head) continue;
      const previous = tail; tail = start;
      if (measure(candidate()) > width) { tail = previous; break; }
    }
    for (const end of prefixes) {
      if (end <= head || end >= tail) continue;
      const previous = head; head = end;
      if (measure(candidate()) > width) { head = previous; break; }
    }
    return candidate();
  }
  // A single folder may itself be wider than the panel. Keep both ends,
  // preserving grapheme clusters and measuring real terminal columns.
  const parts = graphemes(path);
  let left = "", right = "", start = 0, end = parts.length;
  const leftBudget = Math.floor((width - measure("…")) * 0.4);
  while (start < end && measure(left + parts[start]) <= leftBudget) left += parts[start++]!;
  while (end > start && measure(left + "…" + parts[end - 1] + right) <= width) right = parts[--end]! + right;
  while (start < end && measure(left + parts[start] + "…" + right) <= width) left += parts[start++]!;
  return left + "…" + right;
}
