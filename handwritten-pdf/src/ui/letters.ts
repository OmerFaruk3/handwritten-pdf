import { roots, type Alphabet, type Resolved } from '../hand/alphabet.ts';
import type { Entry } from '../scene/inventory.ts';

/** PDF açılmadan çizilecek temel set. */
export const BASIC = [
  ...'abcdefghijklmnopqrstuvwxyz',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  ...'0123456789',
  ...'.,;?!’"(-/˘¨¸',
  ...'+−×√∑∫∂∞<→∈∪[{',
  ...'αβγδεθλμπσφω',
];

/** Kâğıt şablonunun temel seti: ekranda çizilenlerin yanında ders notlarında sık geçen öbür semboller. */
export const SHEET = [...BASIC, ...'ζηκνξρτχψϵϕΓΔΛΞΠΦΨΩ', ...'∇○⊂∧∼∝⇒⇔↔|•∗ℓ′&□'];

/** Harfler satıra oturur, bu yüzden yazılırken satır çizgisi gösterilir. Öbür semboller kendiliğinden yerine oturtulur. */
export const isLined = (sym: string) => /^[\p{L}\p{N}.,;:'’"!?]$/u.test(sym);

/** Bir sembol için istenen örnek sayısı. Harf ve rakamlar çok tekrar eder, onlardan üçer tane istenir. Kâğıt şablonunun düzeni buna bağlıdır. */
export const wanted = (sym: string) => (/^[a-zA-Z\d]$/.test(sym) ? 3 : 1);

/** PDF'i kendi yazına çevirmek için çizilmesi gerekenler, en çok işe yarayan önce. */
export function neededFor(entries: Entry[]): string[] {
  const counts = new Map<string, number>();
  for (const { sym, count } of entries) {
    if (sym !== null) for (const root of roots(sym)) counts.set(root, (counts.get(root) ?? 0) + count);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([sym]) => sym);
}

/** Sıradaki sembol: önce her sembolden birer örnek, sonra harflerin ikinci ve üçüncü örnekleri. */
export function nextLetter(list: string[], alphabet: Alphabet, skipped: ReadonlySet<string>): string | null {
  for (let turn = 1; turn <= 3; turn++) {
    const found = list.find((sym) => !skipped.has(sym) && turn <= wanted(sym) && (alphabet[sym]?.length ?? 0) < turn);
    if (found) return found;
  }
  return null;
}

/** Belgedeki yazının kaçta kaçı kullanıcının elinden çıkıyor? */
export function coverage(entries: Entry[], resolve: (sym: string) => Resolved | null): number {
  let own = 0;
  let total = 0;
  for (const { sym, count } of entries) {
    total += count;
    if (sym !== null && resolve(sym)?.own) own += count;
  }
  return total === 0 ? 0 : own / total;
}
