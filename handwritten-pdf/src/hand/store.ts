import type { Alphabet } from './alphabet.ts';
import type { Drawing } from './ink.ts';
import type { Style } from './write.ts';
import type { Lang } from '../i18n.ts';
import { DEFAULT_PAPER, SIZES, type Paper } from '../notebook/paper.ts';

/** Alfabe bu cihazda, tarayıcının deposunda durur; her sembol ayrı kayıttır, her çizim anında yazılır. */
const ROOT = 'el-yazisi/';
const SHEET = `${ROOT}defter`;
const LANG = `${ROOT}dil`;
const WRITINGS = `${ROOT}yazilar`;
/** Tek yazı varken kullanılan kayıtlar; eski ziyaretçilerin harfleri burada durur. */
const FIRST = 'ilk';
const folder = (writing: string) => (writing === FIRST ? ROOT : `${ROOT}${writing}/`);
const letterKey = (writing: string) => `${folder(writing)}harf/`;
const styleKey = (writing: string) => `${folder(writing)}ayar`;
const FORMAT = 'el-yazisi-alfabe';

export const DEFAULT_STYLE: Style = { mess: 0.5, pen: 0.65, ink: '#1b2f7a', flow: true, free: 0.5, tired: true, strikes: false, seed: 1 };

// Çizimler tam sayı olarak saklanır: konum em'in binde biri, basınç yüzde bir.
const pack = (samples: readonly Drawing[]) => samples.map((d) => d.map((s) => s.map((v, i) => Math.round(v * (i % 3 === 2 ? 100 : 1000)))));
const unpack = (samples: number[][][]): Drawing[] => samples.map((d) => d.map((s) => s.map((v, i) => v / (i % 3 === 2 ? 100 : 1000))));

function isPacked(value: unknown): value is number[][][] {
  const list = (v: unknown, item: (x: unknown) => boolean) => Array.isArray(v) && v.length > 0 && v.every(item);
  return list(value, (d) => list(d, (s) => list(s, (n) => typeof n === 'number' && Number.isFinite(n)) && (s as number[]).length % 3 === 0));
}

/** Kullanıcının ayrı ayrı sakladığı el yazılarından biri: `Özenli`, `Hızlı`. */
export interface Writing {
  id: string;
  /** Kullanıcı ad vermediyse boş. */
  name: string;
}

export interface Writings {
  list: Writing[];
  /** Kullanılan yazının kimliği. */
  current: string;
}

export function loadWritings(): Writings {
  const list: Writing[] = [];
  let current: unknown;
  try {
    const saved = JSON.parse(localStorage.getItem(WRITINGS) ?? '{}') as { list?: unknown; current?: unknown };
    for (const item of Array.isArray(saved.list) ? (saved.list as Partial<Writing>[]) : []) {
      if (typeof item?.id === 'string' && /^(ilk|y\d+)$/.test(item.id) && !list.some((w) => w.id === item.id)) list.push({ id: item.id, name: typeof item.name === 'string' ? item.name : '' });
    }
    current = saved.current;
  } catch (error) {
    console.warn(error);
  }
  if (list.length === 0) list.push({ id: FIRST, name: '' });
  return { list, current: list.find((w) => w.id === current)?.id ?? list[0]!.id };
}

export function saveWritings(writings: Writings): boolean {
  try {
    localStorage.setItem(WRITINGS, JSON.stringify(writings));
    return true;
  } catch {
    return false;
  }
}

/** Listeye boş bir yazı ekler ve ona geçer. */
export function addWriting({ list }: Writings, name: string): Writings {
  const id = `y${Math.max(1, ...list.map((w) => Number(w.id.slice(1)) || 1)) + 1}`;
  return { list: [...list, { id, name }], current: id };
}

/** Yazıyı harfleri ve ayarıyla birlikte siler; listede kalanların ilkine geçilir. */
export function removeWriting({ list }: Writings, id: string): Writings {
  const rest = list.filter((w) => w.id !== id);
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!);
    for (const key of keys) if (key.startsWith(letterKey(id)) || key === styleKey(id)) localStorage.removeItem(key);
  } catch {
    // Depo kapalıysa silinecek bir şey de yoktur.
  }
  return { list: rest, current: rest[0]!.id };
}

export function loadAlphabet(writing = FIRST): Alphabet {
  const letter = letterKey(writing);
  const alphabet: Record<string, Drawing[]> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (!key.startsWith(letter)) continue;
      const value: unknown = JSON.parse(localStorage.getItem(key)!);
      if (isPacked(value)) alphabet[key.slice(letter.length)] = unpack(value);
    }
  } catch (error) {
    console.warn(error);
  }
  return alphabet;
}

/** Kaydedilemezse (depo dolu veya kapalı) false döner; kullanıcı uyarılmalı. */
export function saveLetter(writing: string, sym: string, samples: readonly Drawing[]): boolean {
  const key = letterKey(writing) + sym;
  try {
    if (samples.length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(pack(samples)));
    // Tarayıcının yer açmak için alfabeyi silmemesini ister; reddedilmesi sorun değil.
    void navigator.storage?.persist?.();
    return true;
  } catch {
    return false;
  }
}

/** Her yazının dağınıklığı, kalemi ve mürekkebi kendisinindir. */
export function loadStyle(writing = FIRST): Style {
  try {
    const saved = JSON.parse(localStorage.getItem(styleKey(writing)) ?? '{}') as Partial<Style>;
    const number = (v: unknown, low: number, high: number, fallback: number) => (typeof v === 'number' && v >= low && v <= high ? v : fallback);
    // Eski kayıtta bulunmayan ayarlar varsayılandır.
    const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
    return {
      flow: flag(saved.flow, DEFAULT_STYLE.flow),
      free: number(saved.free, 0, 1, DEFAULT_STYLE.free),
      tired: flag(saved.tired, DEFAULT_STYLE.tired),
      strikes: flag(saved.strikes, DEFAULT_STYLE.strikes),
      mess: number(saved.mess, 0, 1, DEFAULT_STYLE.mess),
      pen: number(saved.pen, 0.3, 1.4, DEFAULT_STYLE.pen),
      ink: saved.ink === null || /^#[0-9a-f]{6}$/.test(saved.ink ?? '') ? saved.ink! : DEFAULT_STYLE.ink,
      seed: number(saved.seed, 0, 2 ** 31, DEFAULT_STYLE.seed),
    };
  } catch {
    return DEFAULT_STYLE;
  }
}

export function saveStyle(writing: string, style: Style) {
  try {
    localStorage.setItem(styleKey(writing), JSON.stringify(style));
  } catch {
    // Ayar saklanamazsa bir sonraki açılışta varsayılana döner.
  }
}

/** Sayfa düzeni: PDF ile aynı ya da defter; defterse hangi kâğıt. */
export interface Layout {
  notebook: boolean;
  paper: Paper;
  /** Sayfalar taranmış kâğıt gibi görünsün: kâğıt dokusu, hafif gölge ve eğiklik. */
  aged: boolean;
}

export function loadLayout(): Layout {
  try {
    const { notebook, paper, aged } = JSON.parse(localStorage.getItem(SHEET) ?? '{}') as { notebook?: unknown; paper?: Partial<Paper>; aged?: unknown };
    const kind = (['lined', 'squared', 'plain'] as const).find((k) => k === paper?.kind) ?? DEFAULT_PAPER.kind;
    const pitch = typeof paper?.pitch === 'number' && paper.pitch >= SIZES.least && paper.pitch <= SIZES.most ? paper.pitch : DEFAULT_PAPER.pitch;
    return { notebook: notebook === true, paper: { kind, pitch }, aged: aged === true };
  } catch {
    return { notebook: false, paper: DEFAULT_PAPER, aged: false };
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
