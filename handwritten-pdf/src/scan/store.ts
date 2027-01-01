import { MODEL_NAMES, MODELS, TOTAL_BYTES, type ModelName } from './models.ts';
import type { Edit } from '../edit/rewrite.ts';
import type { ReadPage } from './read.ts';

/** Modeller ve okunan sayfalar tarayıcının veritabanında durur. Depo kapalıysa site yine çalışır, yalnızca hatırlamaz. */
const NAME = 'el-yazisi-tarama';
const FILES = 'modeller';
const PAGES = 'sayfalar';
/** Okuma kodu sonucu değiştirecek biçimde değişince artırılır; eski okumalar kullanılmaz. */
const VERSION = 1;
/** Okunmuş hâli saklanan belge sayısı. */
const KEEP = 5;

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(FILES);
      request.result.createObjectStore(PAGES);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error!);
  });
  return opened;
}

async function ask<T>(store: string, mode: IDBTransactionMode, make: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await open()).transaction(store, mode);
  const request = make(transaction.objectStore(store));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error!);
  });
}

const quietly = <T>(work: Promise<T>): Promise<T | undefined> =>
  work.catch((error: unknown) => {
    console.warn(error);
    return undefined;
  });

// ─── Modeller ────────────────────────────────────────────────────────────────

/** Özet de anahtarda: dosya değişirse eskisi kullanılmaz. */
const keyOf = (name: ModelName) => `${name}-${MODELS[name].sha256.slice(0, 16)}`;

/** Hangi modeller bu cihazda? */
async function storedModels(): Promise<Map<ModelName, Blob>> {
  const found = new Map<ModelName, Blob>();
  for (const name of MODEL_NAMES) {
    const blob = await quietly(ask<unknown>(FILES, 'readonly', (s) => s.get(keyOf(name))));
    if (blob instanceof Blob && blob.size === MODELS[name].bytes) found.set(name, blob);
  }
  return found;
}

/** İnmesi gereken bayt; sıfırsa okuma hemen başlayabilir. */
export async function missingBytes(): Promise<number> {
  const stored = await storedModels();
  return TOTAL_BYTES - [...stored.keys()].reduce((sum, name) => sum + MODELS[name].bytes, 0);
}

/** Eksik modelleri indirir ve saklar. */
export async function fetchModels(onProgress: (bytes: number, total: number) => void, signal: AbortSignal): Promise<Record<ModelName, Blob>> {
  const files = await storedModels();
  const missing = MODEL_NAMES.filter((name) => !files.has(name));
  const total = missing.reduce((sum, name) => sum + MODELS[name].bytes, 0);
  let done = 0;
  for (const name of missing) {
    const { url, bytes, sha256 } = MODELS[name];
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) throw new Error(`${name}: ${response.status}`);
    const data = new Uint8Array(bytes);
    let at = 0;
    for (const reader = response.body.getReader(); ; ) {
      const { done: ended, value } = await reader.read();
      if (ended) break;
      if (at + value.length > bytes) throw new Error(`${name}: dosya beklenenden büyük`);
      data.set(value, at);
      at += value.length;
      done += value.length;
      onProgress(done, total);
    }
    if (at !== bytes || (await digest(data)) !== sha256) throw new Error(`${name}: dosya beklenenden farklı`);
    const blob = new Blob([data]);
    files.set(name, blob);
    await quietly(ask(FILES, 'readwrite', (s) => s.put(blob, keyOf(name))));
  }
  // Tarayıcı yer açmak için 300 MB'ı silmesin; reddedilmesi sorun değil.
  if (missing.length > 0) void navigator.storage?.persist?.();
  return Object.fromEntries(files) as Record<ModelName, Blob>;
}

const digest = async (data: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');

// ─── Okunan sayfalar ─────────────────────────────────────────────────────────

interface Saved {
  version: number;
  time: number;
  page: ReadPage;
}

/** Dosyanın parmak izi; aynı dosya yeniden açılınca okunmuş sayfaları ve düzeltmeleri bulur. */
export const fingerprint = (data: Uint8Array<ArrayBuffer>) => digest(data).catch(() => null);

export async function loadPage(file: string, page: number): Promise<ReadPage | null> {
  const saved = await quietly(ask<Saved | undefined>(PAGES, 'readonly', (s) => s.get(`${file}/${page}`)));
  return saved?.version === VERSION ? saved.page : null;
}

export async function savePage(file: string, page: number, read: ReadPage): Promise<void> {
  const saved: Saved = { version: VERSION, time: Date.now(), page: read };
  await quietly(ask(PAGES, 'readwrite', (s) => s.put(saved, `${file}/${page}`)));
}

// ─── Sayfada yapılan düzeltmeler ─────────────────────────────────────────────

const EDITS = '/duzeltmeler';

interface SavedEdits {
  version: number;
  /** Sayfa numarasına göre düzeltmeler. */
  pages: Map<number, readonly Edit[]>;
}

export async function loadEdits(file: string): Promise<SavedEdits['pages']> {
  const saved = await quietly(ask<SavedEdits | undefined>(PAGES, 'readonly', (s) => s.get(file + EDITS)));
  return saved?.version === VERSION ? saved.pages : new Map();
}

export async function saveEdits(file: string, pages: SavedEdits['pages']): Promise<void> {
  const saved: SavedEdits = { version: VERSION, pages };
  await quietly(ask(PAGES, 'readwrite', (s) => s.put(saved, file + EDITS)));
}

/** Eski belgelerin okumalarını siler; en son açılanlar kalır. Düzeltmeler küçüktür ve elle yapılmıştır, hep kalır. */
export async function forgetOld(): Promise<void> {
  await quietly(
    (async () => {
      const keys = (await ask(PAGES, 'readonly', (s) => s.getAllKeys())).map(String).filter((key) => !key.endsWith(EDITS));
      const times = new Map<string, number>();
      for (const key of keys) {
        const file = key.slice(0, key.indexOf('/'));
        const saved = await ask<Saved | undefined>(PAGES, 'readonly', (s) => s.get(key));
        times.set(file, Math.max(times.get(file) ?? 0, saved?.version === VERSION ? saved.time : 0));
      }
      const kept = new Set([...times].filter(([, time]) => time > 0).sort((a, b) => b[1] - a[1]).slice(0, KEEP).map(([file]) => file));
      for (const key of keys) if (!kept.has(key.slice(0, key.indexOf('/')))) await ask(PAGES, 'readwrite', (s) => s.delete(key));
    })(),
  );
}
