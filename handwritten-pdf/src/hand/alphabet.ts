import { normalize } from '../symbols/normalize.ts';
import { densify, drawingBox, EVEN, mapDrawing, type Drawing, type Stroke } from './ink.ts';
import { RECIPES } from './recipes.ts';
import readyData from './ready.json' with { type: 'json' };

/** Kullanıcının çizimleri: sembol -> örnekleri. */
export type Alphabet = Readonly<Record<string, readonly Drawing[]>>;

export interface Resolved {
  samples: readonly Drawing[];
  /** Çizim tamamen veya kısmen kullanıcının elinden mi, yoksa hazır setten mi? */
  own: boolean;
}

/** Hazır set: her dokunuş x0,y0,x1,y1… sırasıyla, em'in binde biri. */
const READY: Record<string, Drawing> = Object.fromEntries(
  Object.entries(readyData as Record<string, number[][]>).map(([sym, strokes]) => [
    sym,
    strokes.map((s) => {
      const out: Stroke = [];
      for (let i = 0; i < s.length; i += 2) out.push(s[i]! / 1000, s[i + 1]! / 1000, EVEN);
      return densify(out, 0.05);
    }),
  ]),
);

const COMBINING: Record<string, string> = {
  '\u0300': '`', '\u0301': '´', '\u0302': 'ˆ', '\u0303': '˜', '\u0304': '¯', '\u0306': '˘', '\u0307': '˙', '\u0308': '¨',
  '\u030A': '˚', '\u030B': '˝', '\u030C': 'ˇ', '\u0326': ',', '\u0327': '¸', '\u0328': '˛',
};
const SLASH = '\u0338';

/**
 * Sembolün düz karşılığı: `²` → 2, `ⅈ` → i, `ﬁ` → f i. Yoksa boş liste.
 * Hazır çizimi olan sembole uygulanmaz: Unicode `ϕ` ile `φ` harfini de bir sayar, biz saymayız.
 */
function plainForm(sym: string): string[] {
  const plain = sym.normalize('NFKD').replaceAll('⁄', '/');
  return READY[sym] || plain === sym || /\s/.test(plain) ? [] : [...plain].map((c) => normalize(c).sym);
}

/** Aynı alfabeyle çözülen sembolleri saklayan okuyucu. */
export function reader(alphabet: Alphabet): (sym: string) => Resolved | null {
  const cache = new Map<string, Resolved | null>();

  function resolve(sym: string): Resolved | null {
    const cached = cache.get(sym);
    if (cached !== undefined) return cached;
    cache.set(sym, null); // Kendine dönen bir tarif sonsuz döngü kurmasın.
    const drawn = alphabet[sym];
    let result: Resolved | null = drawn && drawn.length > 0 ? { samples: drawn, own: true } : null;
    if (!result) {
      const derived = derive(sym);
      const ready = READY[sym];
      result = derived?.own || !ready ? derived : { samples: [ready], own: false };
    }
    cache.set(sym, result);
    return result;
  }

  function derive(sym: string): Resolved | null {
    const recipe = RECIPES[sym];
    if (recipe) return cook(recipe);
    // Kullanıcı `i` çizdiyse noktasız `ı`, noktası atılmış aynı harftir.
    if (sym === 'ı' || sym === 'ȷ') return dotless(resolve(sym === 'ı' ? 'i' : 'j'));
    const [base, ...marks] = [...sym.normalize('NFD')];
    if (!base) return null;
    if (marks.length === 0) return row(plainForm(sym));
    if (marks.length === 1 && marks[0] === SLASH) return overlay(normalize(base).sym, 'M68 116 L32 -16');
    return marks.reduce<Resolved | null>((letter, mark) => accent(letter, mark), resolve(marks[0] === '\u0307' || !/[ij]/.test(base) ? base : base === 'i' ? 'ı' : 'ȷ'));
  }

  function cook(recipe: string): Resolved | null {
    if (/^=\S+$/.test(recipe)) return resolve(recipe.slice(1));
    if (/^↻\S+$/.test(recipe)) {
      const from = resolve(recipe.slice(1));
      return from && { ...from, samples: from.samples.map(halfTurn) };
    }
    const [base, lines] = recipe.split(' ~ ');
    if (lines) return overlay(base!, lines);
    const parts: { from: Resolved | null; place: (d: Drawing) => Drawing }[] = [];
    for (const part of recipe.split(' ; ')) {
      const box = /^(\S+) (-?\d+) (-?\d+) (-?\d+) (-?\d+)$/.exec(part);
      if (!box || /^[MO]-?\d/.test(part)) {
        const drawing = parsePath(part);
        parts.push({ from: { samples: [drawing], own: false }, place: (d) => d });
        continue;
      }
      const [x0, y0, x1, y1] = box.slice(2).map((n) => Number(n) / 100) as [number, number, number, number];
      parts.push({ from: resolve(box[1]!), place: (d) => fitInto(d, x0, -y1, x1, -y0) });
    }
    if (parts.some((p) => !p.from)) return null;
    const count = Math.max(...parts.map((p) => p.from!.samples.length));
    return {
      own: parts.some((p) => p.from!.own),
      // Aynı parça iki kez geçiyorsa (`≪`) farklı örnekleri kullanılsın diye sıra kaydırılır.
      samples: Array.from({ length: count }, (_, i) =>
        parts.flatMap((p, k) => p.place(p.from!.samples[(i + k) % p.from!.samples.length]!)),
      ),
    };
  }

  /** Harfleri yan yana dizer: `™` → TM. Boyu ve yeri, yazılırken basılı sembolün kutusundan gelir. */
  function row(letters: string[]): Resolved | null {
    const parts = letters.map((c) => resolve(c));
    if (parts.length === 0 || parts.some((p) => !p)) return null;
    if (parts.length === 1) return parts[0]!;
    let x = 0;
    const drawing = parts.flatMap((p) => {
      const d = p!.samples[0]!;
      const b = drawingBox(d);
      const start = x;
      x += b.x1 - b.x0 + 0.1;
      return mapDrawing(d, (px, py) => [px - b.x0 + start, py]);
    });
    return { own: parts.some((p) => p!.own), samples: [drawing] };
  }

  function overlay(base: string, lines: string): Resolved | null {
    const from = resolve(base);
    if (!from) return null;
    const extra = parsePath(lines);
    return {
      own: from.own,
      samples: from.samples.map((d) => {
        const b = drawingBox(d);
        const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
        // Çok ince (`|`) veya çok basık (`−`) sembolde yüzdeler ek çizgiyi yok etmesin.
        const [ww, hh] = [Math.max(w, 0.3 * h), Math.max(h, 0.6 * w)];
        const [cx, cy] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
        return [...d, ...mapDrawing(extra, (x, y) => [cx + (x - 0.5) * ww, cy + (y + 0.5) * hh])];
      }),
    };
  }

  function accent(letter: Resolved | null, mark: string): Resolved | null {
    const above = COMBINING[mark] ? resolve(COMBINING[mark]) : null;
    if (!letter || !above) return null;
    const below = mark === '\u0327' || mark === '\u0328' || mark === '\u0326';
    const count = Math.max(letter.samples.length, above.samples.length);
    return {
      own: letter.own || above.own,
      samples: Array.from({ length: count }, (_, i) => {
        const base = letter.samples[i % letter.samples.length]!;
        const sign = above.samples[i % above.samples.length]!;
        const [b, s] = [drawingBox(base), drawingBox(sign)];
        const scale = Math.min(1, 0.34 / Math.max(s.x1 - s.x0, 0.01), 0.2 / Math.max(s.y1 - s.y0, 0.01));
        const dx = (b.x0 + b.x1) / 2 - (scale * (s.x0 + s.x1)) / 2;
        const dy = below ? b.y1 - 0.02 - scale * s.y0 : b.y0 - 0.1 - scale * s.y1;
        return [...base, ...mapDrawing(sign, (x, y) => [x * scale + dx, y * scale + dy])];
      }),
    };
  }

  return resolve;
}

function halfTurn(d: Drawing): Drawing {
  const b = drawingBox(d);
  return mapDrawing(d, (x, y) => [b.x0 + b.x1 - x, b.y0 + b.y1 - y]);
}

/** Çizimi verilen kutuya oturtur; sınırlar ters verilirse aynalar. Eni veya boyu olmayan çizim ortalanır. */
export function fitInto(d: Drawing, x0: number, y0: number, x1: number, y1: number): Drawing {
  const b = drawingBox(d);
  const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
  const [tw, th] = [x1 - x0, y1 - y0];
  let sx = w > 0.03 ? tw / w : 0;
  let sy = h > 0.03 ? th / h : 0;
  // Düz çizgide elin küçük dalgası korunur: `−` tam yatay cetvel çizgisine dönmez.
  if (w > 0.03 && h < 0.2 * w && Math.abs(th) < 0.2 * Math.abs(tw)) sy = Math.min(1, Math.abs(sx));
  if (h > 0.03 && w < 0.2 * h && Math.abs(tw) < 0.2 * Math.abs(th)) sx = Math.min(1, Math.abs(sy));
  const [cx, cy] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  return mapDrawing(d, (x, y) => [(x0 + x1) / 2 + (x - cx) * sx, (y0 + y1) / 2 + (y - cy) * sy]);
}

/** Harfin tepesinde ayrı duran küçük dokunuşu (nokta) atar. */
function dotless(letter: Resolved | null): Resolved | null {
  if (!letter) return null;
  return {
    own: letter.own,
    samples: letter.samples.map((d) => {
      if (d.length < 2) return d;
      const all = drawingBox(d);
      const rest = d.filter((s) => {
        const b = drawingBox([s]);
        return b.y1 > all.y0 + 0.35 * (all.y1 - all.y0) || b.x1 - b.x0 > 0.3;
      });
      return rest.length > 0 ? rest : d;
    }),
  };
}

/** Tarif dilindeki çizgileri (birim: em'in yüzde biri, y yukarı) kalem yoluna çevirir. */
export function parsePath(source: string): Drawing {
  const out: Drawing = [];
  let stroke: Stroke = [];
  const add = (x: number, y: number) => stroke.push(x / 100, -y / 100, EVEN);
  for (const [, cmd, args] of source.matchAll(/([MLCQO])([^MLCQO;]*)/g)) {
    const n = args!.trim().split(/[\s,]+/).map(Number);
    if (cmd === 'M' || cmd === 'O') out.push((stroke = []));
    if (cmd === 'O') {
      // Elle çizilen halka tepeden başlar, başladığı yeri biraz geçer.
      for (let i = 0; i <= 22; i++) {
        const t = -Math.PI / 2 - 0.3 - (i / 20) * 2 * Math.PI;
        add(n[0]! + n[2]! * Math.cos(t), n[1]! - n[3]! * Math.sin(t));
      }
    } else if (cmd === 'M' || cmd === 'L') {
      for (let i = 0; i < n.length; i += 2) add(n[i]!, n[i + 1]!);
    } else {
      const size = cmd === 'C' ? 6 : 4;
      for (let i = 0; i < n.length; i += size) {
        const [px, py] = [stroke.at(-3)! * 100, stroke.at(-2)! * -100];
        for (let k = 1; k <= 10; k++) {
          const t = k / 10;
          const u = 1 - t;
          if (cmd === 'C') {
            const at = (o: number, p: number) => u ** 3 * p + 3 * u * u * t * n[i + o]! + 3 * u * t * t * n[i + 2 + o]! + t ** 3 * n[i + 4 + o]!;
            add(at(0, px), at(1, py));
          } else {
            const at = (o: number, p: number) => u * u * p + 2 * u * t * n[i + o]! + t * t * n[i + 2 + o]!;
            add(at(0, px), at(1, py));
          }
        }
      }
    }
  }
  return out.map((s) => densify(s, 0.05));
}


/**
 * Sembolü çizmek için hangi sembollerin çizilmesi yeter? `≤` için `<` ve `−`, `ğ` için `g` ve `˘`.
 * Kullanıcıya yalnızca bunlar sorulur; isteyen türetilen sembolü de ayrıca çizebilir.
 */
export function roots(sym: string): string[] {
  const visit = (s: string, depth: number): string[] => {
    if (depth > 6) return [s];
    const recipe = RECIPES[s];
    if (recipe) {
      if (/^[=↻]\S+$/.test(recipe)) return visit(recipe.slice(1), depth + 1);
      const [base, lines] = recipe.split(' ~ ');
      if (lines) return visit(base!, depth + 1);
      const parts = recipe.split(' ; ').flatMap((part) => /^(\S+)(?: -?\d+){4}$/.exec(part)?.[1] ?? []);
      return parts.length > 0 ? parts.flatMap((p) => visit(p, depth + 1)) : [s];
    }
    if (s === 'ı') return ['i'];
    if (s === 'ȷ') return ['j'];
    const [base, ...marks] = [...s.normalize('NFD')];
    if (!base) return [s];
    if (marks.length === 0) {
      const plain = plainForm(s);
      return plain.length > 0 ? plain.flatMap((c) => visit(c, depth + 1)) : [s];
    }
    if (marks[0] === SLASH) return visit(normalize(base).sym, depth + 1);
    const signs = marks.map((m) => COMBINING[m]);
    return signs.every((m) => m !== undefined) ? [base, ...signs.flatMap((m) => visit(m!, depth + 1))] : [s];
  };
  return [...new Set(visit(sym, 0))];
}

/** Hazır seti olan bütün semboller; "Bütün semboller" listesi için. */
export const KNOWN: string[] = [...new Set([...Object.keys(READY), ...Object.keys(RECIPES)])];
