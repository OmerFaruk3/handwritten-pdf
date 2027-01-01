import { height, overlapY, width, type Box } from '../scene/geometry.ts';
import type { Glyph, Scene } from '../scene/merge.ts';
import { blocksOf, type Block, type SolidBlock, type TextBlock } from './blocks.ts';
import { regionsOf } from './regions.ts';
import { boxOf, isLetter, text, type Token } from './rows.ts';
import { first, joinRows, last, vocabulary } from './words.ts';

/** Belgenin akışındaki tek blok. Sırası ve deftere girip girmeyeceği kullanıcı tarafından değiştirilebilir. */
export type StoryBlock = (SolidBlock | (TextBlock & { tokens: Token[] })) & {
  id: string;
  /** Defterde anlamı kalmayan yazı: sayfa numarası, her sayfada yinelenen üst başlık, kenar damgası. */
  extra: boolean;
  /** Sonraki blokla aynı sayfada kalır: şekil ile açıklaması, başlık ile ilk satırlar. */
  keep: boolean;
};

export interface Story {
  blocks: StoryBlock[];
  /** Belgenin ana yazı boyu, punto. */
  body: number;
  /** Birleşen kelimelerden kaldırılan satır sonu tireleri. */
  dropped: number;
}

/**
 * Bütün sayfaları okuma sırasıyla tek akışa dizer; sütunu veya sayfayı aşan paragrafları birleştirir.
 * `numbers`: sayfaların PDF'teki numaraları. Bloğun kimliği buna bağlıdır: başka sayfalar seçilince değişmez.
 */
export function storyOf(scenes: Scene[], numbers = scenes.map((_, i) => i + 1)): Story {
  const body = bodySize(scenes);
  const names = new Set<string>();
  /** Kimlik bloğun sayfadaki yeridir: sayfada bir kelime silinince öbür blokların kimliği kaymaz. */
  const nameOf = (block: Block, number: number) => {
    const [base, left] = block.kind === 'text' ? [block.rows[0]![0]!.base, block.rows[0]![0]!.box.x0] : [block.strips[0]?.base ?? block.box.y0, block.box.x0];
    let name = `${number}-${Math.round(base)}-${Math.round(left / 12)}`;
    while (names.has(name)) name += '+';
    names.add(name);
    return name;
  };
  const running = runningGlyphs(scenes, body);
  const blocks: StoryBlock[] = [];
  let open: TextBlock | null = null;
  const indents: number[] = [];

  scenes.forEach((scene, page) => {
    const add = (block: Block, extra = false) => blocks.push({ ...block, id: nameOf(block, numbers[page]!), extra, keep: false, tokens: [] } as StoryBlock);
    const heads = running[page]!;
    const glyphs = scene.glyphs.filter((g) => !heads.has(g));
    const turned = glyphs.filter((g) => g.angle !== 0);
    if (turned.length > 0.5 * glyphs.length || (glyphs.length === 0 && scene.graphics.length > 0)) {
      // Yan basılmış ya da yalnızca resimden oluşan sayfa bölünmeden taşınır.
      const box = glyphs.length > 0 ? boxOf([...glyphs, ...scene.graphics.filter((g) => width(g.box) < 0.95 * scene.width)]) : { x0: 0, y0: 0, x1: scene.width, y1: scene.height };
      add(whole(glyphs, scene, box, page, body));
      open = null;
    } else {
      for (const region of regionsOf(scene, glyphs, scene.rules, body)) {
        let started = false;
        for (const block of blocksOf(region, page, body)) {
          if (block.kind === 'solid') {
            const side = block.role !== 'figure' && block.strips.every((s) => s.glyphs.every((g) => g.angle !== 0));
            add(block, side);
            if (block.role === 'formula' || block.role === 'lines') {
              if (!side) [open, started] = [null, true];
            }
            continue;
          }
          if (block.role === 'body' && !started && open && continues(open, block, indents)) {
            started = true;
            open.rows.push(...block.rows);
            open.room = block.room;
            continue;
          }
          add(block);
          if (block.role === 'caption' || block.role === 'note') continue;
          started = true;
          if (block.role === 'body') indents.push(block.first);
          open = block.role === 'heading' ? null : (blocks.at(-1) as TextBlock);
        }
      }
    }
    if (heads.size > 0) for (const line of linesOf([...heads])) add(whole(line, scene, boxOf(line), page, body), true);
  });

  bind(blocks);
  const known = vocabulary(blocks.flatMap((b) => (b.kind === 'text' ? [b.rows] : [])));
  let dropped = 0;
  for (const block of blocks) {
    if (block.kind !== 'text') continue;
    const joined = joinRows(block.rows, known);
    block.tokens = joined.tokens;
    dropped += joined.dropped.length;
  }
  return { blocks, body, dropped };
}

function whole(glyphs: Glyph[], scene: Scene, box: Box, page: number, body: number): SolidBlock {
  const strip = { glyphs, rules: glyphs.length > 20 ? scene.rules : [], box, base: glyphs[0]?.angle === 0 ? glyphs[0].origin[1] : box.y1 };
  return { kind: 'solid', role: 'figure', strips: [strip], numbers: [], size: body, page, box, clip: scene.graphics.length > 0 && height(box) > 3 * body ? box : null, center: true };
}

/** En çok geçen yazı boyu. */
export function bodySize(scenes: Scene[]): number {
  const count = new Map<number, number>();
  for (const { glyphs } of scenes) for (const g of glyphs) if (isLetter(g)) count.set(Math.round(g.size * 10) / 10, (count.get(Math.round(g.size * 10) / 10) ?? 0) + 1);
  let best = 10;
  let most = 0;
  for (const [size, n] of count) if (n > most) [best, most] = [size, n];
  return best;
}

/** Önceki sütunda yarım kalan paragraf burada mı sürüyor? */
function continues(open: TextBlock, next: TextBlock, indents: number[]): boolean {
  if (Math.abs(open.size - next.size) > 0.07 * open.size || next.center) return false;
  const end = open.rows.at(-1)!.at(-1)!;
  const tail = last(end)?.sym ?? '';
  const head = first(next.rows[0]![0])?.sym ?? '';
  // İspat kutusundan sonra yeni paragraf başlar.
  if (tail === '') return false;
  if (tail === '-' && open.room < 1.5) return true;
  if (next.first > 0.5) return false;
  if (/^\p{Ll}$/u.test(head)) return true;
  if (open.room > 1.5) return false;
  if (!/[.!?:]/.test(text(end).slice(-2))) return true;
  // Cümle tam satır sonunda bitmiş. Belgede yeni paragraflar girintiliyse, girintisiz satır devamdır.
  return indents.filter((i) => i > 0.5).length > 0.5 * indents.length;
}

/** Şekli açıklamasına, başlığı ardından gelen yazıya bağlar. */
function bind(blocks: StoryBlock[]) {
  const zone = (b: StoryBlock | undefined) => b?.kind === 'solid' && (b.role === 'figure' || b.role === 'table') && !b.extra;
  blocks.forEach((block, i) => {
    if (block.kind !== 'text') return;
    if (block.role === 'heading') block.keep = true;
    if (block.role !== 'caption') return;
    if (zone(blocks[i - 1]) && !(zone(blocks[i + 1]) && blocks[i - 1]!.keep)) blocks[i - 1]!.keep = true;
    else if (zone(blocks[i + 1])) block.keep = true;
  });
}

// ─── Üst ve alt başlıklar ────────────────────────────────────────────────────

/** Taban çizgisi aynı olan semboller, yukarıdan aşağıya. */
function linesOf(glyphs: Glyph[]): Glyph[][] {
  const lines: Glyph[][] = [];
  for (const g of [...glyphs].sort((a, b) => a.origin[1] - b.origin[1])) {
    const last = lines.at(-1);
    if (last && g.origin[1] - last[0]!.origin[1] < 0.3 * g.size && g.angle === last[0]!.angle) last.push(g);
    else lines.push([g]);
  }
  return lines.map((line) => line.sort((a, b) => a.box.x0 - b.box.x0));
}

const PAGE_NUMBER = /^[-–—|\s(]*(page|sayfa|p\.|s\.)?(\d{1,4}|[ivxlc]{1,7})((of|\/)\d{1,4})?[-–—|\s)]*$/i;

/** Her sayfada sayfa numarası ve yinelenen başlık satırları. */
function runningGlyphs(scenes: Scene[], body: number): Set<Glyph>[] {
  const pages = scenes.map((scene) => {
    const lines = linesOf(scene.glyphs.filter((g) => g.angle === 0));
    const edge = (line: Glyph[], next: Glyph[] | undefined, top: boolean) => {
      const box = boxOf(line);
      const far = top ? box.y1 < 0.14 * scene.height : box.y0 > 0.86 * scene.height;
      const gap = next ? -overlapY(box, boxOf(next)) : Infinity;
      return { line, top, base: line[0]!.origin[1], label: text({ glyphs: line }), far, gap };
    };
    const n = lines.length;
    const edges = [];
    for (let i = 0; i < Math.min(2, n - 1); i++) edges.push(edge(lines[i]!, lines[i + 1], true), edge(lines[n - 1 - i]!, lines[n - 2 - i], false));
    return edges.filter((f) => f.far);
  });
  /** Baştaki ya da sondaki sayı; sayfadan sayfaya birer artıyorsa sayfa numarasıdır. */
  const outer = (label: string) => [/^\d{1,4}/, /\d{1,4}$/].map((r) => Number(r.exec(label)?.[0] ?? NaN));
  const plain = (label: string) => label.replace(/\d+/g, '#');
  const found = pages.map((lines, page) => {
    const out = new Set<(typeof lines)[number]>();
    for (const line of lines) {
      const { base, label, gap } = line;
      const others = pages.flatMap((p, k) => (k === page ? [] : p.map((l) => ({ ...l, page: k })))).filter((l) => Math.abs(l.base - base) < 3);
      const repeated = label.length > 3 && others.some((l) => plain(l.label) === plain(label));
      const counted = outer(label).some((v, side) => !Number.isNaN(v) && others.filter((l) => outer(l.label)[side]! - l.page === v - page).length >= 2);
      const alone = PAGE_NUMBER.test(label) && gap > 0.9 * body;
      if (alone || ((repeated || counted) && (gap > 0.7 * body || others.length > 3))) out.add(line);
    }
    return out;
  });
  // İlk sayfada sayfa numarasının yerinde duran `Preprint submitted to …` gibi notlar da akışa girmez.
  const feet = found.flatMap((set) => [...set].filter((l) => !l.top).map((l) => l.base));
  return pages.map((lines, page) => {
    const foot = (l: (typeof lines)[number]) => !l.top && l.gap > 0.7 * body && feet.filter((base) => Math.abs(base - l.base) < 3).length > 0.4 * pages.length;
    return new Set(lines.filter((l) => found[page]!.has(l) || foot(l)).flatMap((l) => l.line));
  });
}

