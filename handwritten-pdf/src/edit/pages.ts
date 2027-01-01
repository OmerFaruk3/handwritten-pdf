/** `1-5, 8` gibi yazılmış sayfa seçimini okur; numaralar sıralı ve tekrarsız döner. Anlaşılmıyorsa null. */
export function parsePages(text: string, total: number): number[] | null {
  const chosen = new Set<number>();
  for (const part of text.replace(/\s*[-–—]\s*/g, '-').split(/[,;\s]+/)) {
    if (part === '') continue;
    const [, a, b] = /^(\d+)(?:-(\d+))?$/.exec(part) ?? [];
    if (!a) return null;
    const [from, to] = [Number(a), Number(b ?? a)].sort((x, y) => x - y) as [number, number];
    for (let n = Math.max(1, from); n <= Math.min(total, to); n++) chosen.add(n);
  }
  return chosen.size > 0 ? [...chosen].sort((x, y) => x - y) : null;
}

/** Sayfa numaralarının kısa yazılışı: `1-5, 8`. */
export function formatPages(numbers: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const n of numbers) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');
}
