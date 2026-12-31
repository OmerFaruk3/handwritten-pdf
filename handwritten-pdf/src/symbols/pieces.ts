/**
 * TeX bazı sembolleri parçalardan kurar: uzun parantez üst + orta + alt parçadan,
 * `↦` küçük bir çubuk ile oktan. Unicode'da karşılığı olan parçalar (⎛ ⎜ ⎝ gibi)
 * kendi karakteriyle, olmayanlar aşağıdaki özel kodlarla gösterilir.
 * Bu kodlar yalnızca program içinde kullanılır; merge.ts hepsini birleştirir.
 */
export const RADICAL_EXT = '\uE001';
export const RADICAL_TOP = '\uE002';
/** Yatay süslü parantezin uçları: kıvrımın baktığı yöne göre. */
export const TIP_DOWN_LEFT = '\uE003';
export const TIP_DOWN_RIGHT = '\uE004';
export const TIP_UP_LEFT = '\uE005';
export const TIP_UP_RIGHT = '\uE006';
export const DOUBLE_EXT = '\uE007';
export const ARROW_TOP = '\uE008';
export const ARROW_BOTTOM = '\uE009';
export const DOUBLE_ARROW_TOP = '\uE00A';
export const DOUBLE_ARROW_BOTTOM = '\uE00B';
/** `↦` okunun başındaki çubuk. */
export const MAPS_BAR = '\uE00C';
/** `↪` ve `↩` oklarının kancası. */
export const HOOK_LEFT = '\uE00D';
export const HOOK_RIGHT = '\uE00E';
/** `⇢` okunun kesik çizgisi ve uçları. */
export const DASH = '\uE00F';
export const DASH_HEAD_RIGHT = '\uE010';
export const DASH_HEAD_LEFT = '\uE011';
/** `ł` harfinin çizgisi. */
export const L_STROKE = '\uE012';
/** Yatay süslü parantezin uzayan düz parçası. */
export const BRACE_EXT = '\uE013';
/** Üstüne bindiği sembolü olumsuzlayan eğik çizgi. */
export const NOT = '\u0338';

export const isInternal = (sym: string) => /[\uE001-\uE013]/.test(sym);
