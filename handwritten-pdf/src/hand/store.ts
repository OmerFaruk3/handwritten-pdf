import type { Alphabet } from './alphabet.ts';
import type { Drawing } from './ink.ts';
import type { Style } from './write.ts';
import type { Lang } from '../i18n.ts';
import { DEFAULT_PAPER, SIZES, type Paper } from '../notebook/paper.ts';

/** Alfabe bu cihazda, tarayıcının deposunda durur; her sembol ayrı kayıttır, her çizim anında yazılır. */
const LETTER = 'el-yazisi/harf/';
const STYLE = 'el-yazisi/ayar';
const SHEET = 'el-yazisi/defter';
const LANG = 'el-yazisi/dil';
const FORMAT = 'el-yazisi-alfabe';

export const DEFAULT_STYLE: Style = { mess: 0.5, pen: 0.65, ink: '#1b2f7a', seed: 1 };

// Çizimler tam sayı olarak saklanır: konum em'in binde biri, basınç yüzde bir.
const pack = (samples: readonly Drawing[]) => samples.map((d) => d.map((s) => s.map((v, i) => Math.round(v * (i % 3 === 2 ? 100 : 1000)))));
const unpack = (samples: number[][][]): Drawing[] => samples.map((d) => d.map((s) => s.map((v, i) => v / (i % 3 === 2 ? 100 : 1000))));

function isPacked(value: unknown): value is number[][][] {
  const list = (v: unknown, item: (x: unknown) => boolean) => Array.isArray(v) && v.length > 0 && v.every(item);
  return list(value, (d) => list(d, (s) => list(s, (n) => typeof n === 'number' && Number.isFinite(n)) && (s as number[]).length % 3 === 0));
}

export function loadAlphabet(): Alphabet {
  const alphabet: Record<string, Drawing[]> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (!key.startsWith(LETTER)) continue;
      const value: unknown = JSON.parse(localStorage.getItem(key)!);
      if (isPacked(value)) alphabet[key.slice(LETTER.length)] = unpack(value);
    }
  } catch (error) {
    console.warn(error);
  }
  return alphabet;
}

/** Kaydedilemezse (depo dolu veya kapalı) false döner; kullanıcı uyarılmalı. */
export function saveLetter(sym: string, samples: readonly Drawing[]): boolean {
  try {
    if (samples.length === 0) localStorage.removeItem(LETTER + sym);
    else localStorage.setItem(LETTER + sym, JSON.stringify(pack(samples)));
    // Tarayıcının yer açmak için alfabeyi silmemesini ister; reddedilmesi sorun değil.
    void navigator.storage?.persist?.();
    return true;
  } catch {
    return false;
  }
}

export function loadStyle(): Style {
  try {
    const saved = JSON.parse(localStorage.getItem(STYLE) ?? '{}') as Partial<Style>;
    const number = (v: unknown, low: number, high: number, fallback: number) => (typeof v === 'number' && v >= low && v <= high ? v : fallback);
    return {
      mess: number(saved.mess, 0, 1, DEFAULT_STYLE.mess),
      pen: number(saved.pen, 0.3, 1.4, DEFAULT_STYLE.pen),
      ink: saved.ink === null || /^#[0-9a-f]{6}$/.test(saved.ink ?? '') ? saved.ink! : DEFAULT_STYLE.ink,
      seed: number(saved.seed, 0, 2 ** 31, DEFAULT_STYLE.seed),
    };
  } catch {
    return DEFAULT_STYLE;
  }
}

export function saveStyle(style: Style) {
  try {
    localStorage.setItem(STYLE, JSON.stringify(style));
  } catch {
    // Ayar saklanamazsa bir sonraki açılışta varsayılana döner.
  }
}

/** Sayfa düzeni: PDF ile aynı ya da defter; defterse hangi kâğıt. */
export interface Layout {
  notebook: boolean;
  paper: Paper;
}

export function loadLayout(): Layout {
  try {
    const { notebook, paper } = JSON.parse(localStorage.getItem(SHEET) ?? '{}') as { notebook?: unknown; paper?: Partial<Paper> };
    const kind = (['lined', 'squared', 'plain'] as const).find((k) => k === paper?.kind) ?? DEFAULT_PAPER.kind;
    const pitch = typeof paper?.pitch === 'number' && paper.pitch >= SIZES.least && paper.pitch <= SIZES.most ? paper.pitch : DEFAULT_PAPER.pitch;
    return { notebook: notebook === true, paper: { kind, pitch } };
  } catch {
    return { notebook: false, paper: DEFAULT_PAPER };
  }
}

export function saveLayout(layout: Layout) {
  try {
    localStorage.setItem(SHEET, JSON.stringify(layout));
  } catch {
    // Ayar saklanamazsa bir sonraki açılışta varsayılana döner.
  }
}

/** Kullanıcının seçtiği dil; seçmediyse tarayıcınınki. */
export function loadLang(): Lang {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(LANG);
  } catch {
    // Depo kapalıysa tarayıcının diline bakılır.
  }
  return saved === 'tr' || saved === 'en' ? saved : navigator.language.startsWith('tr') ? 'tr' : 'en';
}

export function saveLang(lang: Lang) {
  try {
    localStorage.setItem(LANG, lang);
  } catch {
    // Saklanamazsa bir sonraki açılışta tarayıcının dili gelir.
  }
}

export const toFile = (alphabet: Alphabet) =>
  JSON.stringify({ format: FORMAT, version: 1, letters: Object.fromEntries(Object.entries(alphabet).map(([sym, samples]) => [sym, pack(samples)])) });

/** Dışa aktarılmış alfabeyi okur; dosya bu siteden değilse hata verir. */
export function fromFile(text: string): Alphabet {
  const file = JSON.parse(text) as { format?: string; letters?: Record<string, unknown> };
  if (file.format !== FORMAT || typeof file.letters !== 'object' || file.letters === null) throw new Error('Alfabe dosyası değil');
  return Object.fromEntries(Object.entries(file.letters).flatMap(([sym, samples]) => (isPacked(samples) ? [[sym, unpack(samples)]] : [])));
}
