import { hash, random, spread, type Random } from './random.ts';

/** Yazının satırları ve kelimeleri ilgilendiren serbestliği; harflerin biçimi buna bağlı değildir. */
export interface Freedom {
  /** 0: satırlar aynı hizadan başlar, 1: çok serbest. */
  free: number;
  /** Sayfa sonuna doğru yazı büyür ve dağılır. */
  tired: boolean;
  /** Arada bir kelime yanlış başlanıp karalanır. */
  strikes: boolean;
  /** "Yeniden yaz" bunu değiştirir. */
  seed: number;
}

export const NEAT: Freedom = { free: 0, tired: false, strikes: false, seed: 1 };

/** Elin yorgunluğu: sayfanın başında 0, sonunda 1. Yeni sayfada el dinlenmiştir. */
export function tiredness(y: number, height: number): number {
  const t = Math.min(1, Math.max(0, (y / height - 0.2) / 0.72));
  return t * t * (3 - 2 * t);
}

/** Bir satırın düzgün satırdan farkı. Yatay uzunluklar em; düşeyler -1 ile 1 arasındadır, ölçüsünü düzen belirler. */
export interface Sway {
  /** Satır başının sağa kayması. */
  start: number;
  /** Satır sonunun erken bitmesi. */
  end: number;
  /** Satırın sonuna doğru alçalması; eksi ise yükselir. */
  rise: number;
  /** Bütün satırın inip kalkması. */
  lift: number;
}

const STILL: Sway = { start: 0, end: 0, rise: 0, lift: 0 };

/**
 * Sayfadaki satırların serbestliği; `key` sayfanın ya da sütunun adıdır. Komşu satırlar birbirine benzer: kenar yavaş yavaş kayar, her satır buna
 * biraz da kendinden katar. Satırın yeri aynıysa sonuç da aynıdır; başka satırın değişmesi onu oynatmaz.
 */
export function swayer({ free, tired, seed }: Freedom, key: string, height: number): (y: number) => Sway {
  if (free === 0) return () => STILL;
  const r = random(hash(seed, 'satırlar', key));
  const [a, b, c] = [r() * 6.283, r() * 6.283, r() * 6.283];
  // Kenar çoğu elde aşağı indikçe sağa kaçar, kimi sayfada biraz sola.
  const slide = -0.45 + 1.6 * r();
  const lean = spread(r);
  return (y) => {
    const own = random(hash(seed, 'satır', key, Math.round(y)));
    const k = free * (tired ? 1 + 0.45 * tiredness(y, height) : 1);
    return {
      start: k * (0.45 * Math.sin(y / 47 + a) + 0.25 * Math.sin(y / 19 + b) + 0.6 * spread(own) + 1.7 * slide * (y / height)),
      end: k * (2 * own() - 0.35),
      rise: k * (0.45 * lean + 0.4 * Math.sin(y / 83 + c) + 0.35 * spread(own)),
      lift: k * spread(own),
    };
  };
}

/** Kelime aralığının serbestliği; en dar hâli de kelimeleri ayırmaya yeter. */
export const uneven = (r: Random, free: number) => (free === 0 ? 1 : 1 + free * (0.25 + 0.45 * spread(r)));
