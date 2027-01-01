/** Kalemin geçtiği yolun bir noktası: konum ve çizginin oradaki yarı kalınlığı. Birim görüntü noktasıdır. */
export type Point = [x: number, y: number, r: number];

interface Edge {
  /** Uçlardaki düğümler. Kapalı halkada ikisi de null. */
  a: Node | null;
  b: Node | null;
  points: Point[];
}

interface Node {
  x: number;
  y: number;
  r: number;
}

/**
 * Mürekkep lekesinin ortasından geçen kalem yollarını bulur: leke tek nokta kalınlığına inceltilir,
 * çizgiler kavşaklarda ayrılır, sonra en düz devam edenler birbirine bağlanır. Böylece `×` iki düz çizgi olur.
 */
export function trace(mask: Uint8Array, width: number, height: number): Point[][] {
  const radius = distances(mask, width, height);
  const ink: Ink = (x, y) => x >= 0 && y >= 0 && x < width && y < height && mask[Math.floor(y) * width + Math.floor(x)] === 1;
  const edges = simplify(graph(thin(mask, width, height), radius, width, height), ink);
  extend(edges, ink);
  return join(edges).map(orient);
}

type Ink = (x: number, y: number) => boolean;

/** Her mürekkep noktasının en yakın kâğıda uzaklığı, yani çizginin yarı kalınlığı. */
function distances(mask: Uint8Array, width: number, height: number): Float32Array {
  const d = new Float32Array(mask.length);
  const far = width + height;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : d[y * width + x]!);
  const S = Math.SQRT2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) d[y * width + x] = Math.min(far, at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + S, at(x + 1, y - 1) + S);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (mask[i]) d[i] = Math.min(d[i]!, at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + S, at(x - 1, y + 1) + S);
    }
  }
  // Uzaklık noktanın ortasından ölçülür; kenar yarım nokta daha içeridedir.
  return d.map((v) => Math.max(0, v - 0.5));
}

/** Zhang-Suen inceltmesi. */
function thin(mask: Uint8Array, width: number, height: number): Uint8Array {
  // Kenarda bir boş sıra: komşulara bakarken sınır denetimi gerekmez.
  const w = width + 2;
  const s = new Uint8Array(w * (height + 2));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) s[(y + 1) * w + x + 1] = mask[y * width + x]!;
  const around = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1];
  let ink = [...s.keys()].filter((i) => s[i]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const pass of [0, 1]) {
      const drop: number[] = [];
      for (const i of ink) {
        const n = around.map((o) => s[i + o]!);
        const count = n.reduce((sum, v) => sum + v, 0);
        if (count < 2 || count > 6) continue;
        let steps = 0;
        for (let k = 0; k < 8; k++) if (!n[k] && n[(k + 1) % 8]) steps++;
        if (steps !== 1) continue;
        const [north, east, south, west] = [n[0]!, n[2]!, n[4]!, n[6]!];
        if (pass === 0 ? (north && east && south) || (east && south && west) : (north && east && west) || (north && south && west)) continue;
        drop.push(i);
      }
      if (drop.length === 0) continue;
      changed = true;
      for (const i of drop) s[i] = 0;
      ink = ink.filter((i) => s[i]);
    }
  }
  const out = new Uint8Array(mask.length);
  for (const i of ink) out[(Math.floor(i / w) - 1) * width + (i % w) - 1] = 1;
  return out;
}

function graph(skeleton: Uint8Array, radius: Float32Array, width: number, height: number): Edge[] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && skeleton[y * width + x] === 1;
  const neighbors = (i: number): number[] => {
    const x = i % width;
    const y = (i - x) / width;
    const out: number[] = [];
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) if (on(x + dx, y + dy)) out.push(i + dy * width + dx);
    // Çapraz komşu yalnızca araya düz komşu girmiyorsa sayılır; yoksa her köşe sahte bir kavşak olur.
    for (const [dx, dy] of [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const) {
      if (on(x + dx, y + dy) && !on(x + dx, y) && !on(x, y + dy)) out.push(i + dy * width + dx);
    }
    return out;
  };
  const point = (i: number): Point => [(i % width) + 0.5, Math.floor(i / width) + 0.5, radius[i]!];

  const pixels = [...skeleton.keys()].filter((i) => skeleton[i]);
  const links = new Map(pixels.map((i) => [i, neighbors(i)]));
  // Yan yana kavşak noktaları tek düğümdür.
  const nodes = new Map<number, Node>();
  for (const i of pixels) {
    if (links.get(i)!.length === 2 || nodes.has(i)) continue;
    const group = [i];
    const node: Node = { x: 0, y: 0, r: 0 };
    nodes.set(i, node);
    for (const j of group) {
      if (links.get(j)!.length < 3) continue;
      for (const k of links.get(j)!) {
        if (nodes.has(k) || links.get(k)!.length < 3) continue;
        nodes.set(k, node);
        group.push(k);
      }
    }
    for (const j of group) {
      const [x, y, r] = point(j);
      node.x += x / group.length;
      node.y += y / group.length;
      node.r = Math.max(node.r, r);
    }
  }

  const edges: Edge[] = [];
  const used = new Set<number>();
  const direct = new Set<string>();
  for (const [start, node] of nodes) {
    if (links.get(start)!.length === 0) edges.push({ a: node, b: node, points: [point(start)] });
    for (const first of links.get(start)!) {
      const other = nodes.get(first);
      if (other) {
        // Aralarında nokta olmayan iki ayrı düğüm.
        const key = [start, first].sort((p, q) => p - q).join();
        if (other !== node && !direct.has(key)) edges.push({ a: node, b: other, points: [point(start), point(first)] });
        direct.add(key);
        continue;
      }
      if (used.has(first)) continue;
      const points = [point(start)];
      let [previous, current] = [start, first];
      while (!nodes.has(current)) {
        used.add(current);
        points.push(point(current));
        const next = links.get(current)!.find((k) => k !== previous && !(used.has(k) && !nodes.has(k)));
        if (next === undefined) break;
        [previous, current] = [current, next];
      }
      if (nodes.has(current)) points.push(point(current));
      edges.push({ a: node, b: nodes.get(current) ?? null, points });
    }
  }
  // Kalanlar düğümü olmayan kapalı halkalar (`o`, `0`): en tepeden başlatılır.
  for (const i of pixels) {
    if (used.has(i) || nodes.has(i)) continue;
    const loop: number[] = [];
    for (let current: number | undefined = i; current !== undefined; current = links.get(current)!.find((k) => !used.has(k))) {
      used.add(current);
      loop.push(current);
    }
    edges.push({ a: null, b: null, points: [...loop, i].map(point) });
  }
  return edges;
}

const length = (points: Point[]) => {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  return sum;
};

/** İnceltmenin yan ürünlerini temizler: kenar pürüzünden çıkan dikenler ve kesişmeyi ikiye bölen köprüler. */
function simplify(edges: Edge[], ink: Ink): Edge[] {
  const degree = (n: Node | null) => edges.reduce((sum, e) => sum + (e.a === n ? 1 : 0) + (e.b === n ? 1 : 0), 0);
  const kept = new Set<Edge>();
  for (let again = true; again; ) {
    again = false;
    // Bir ucu boşta, öbürü kavşakta olan kısa dallar.
    const twigs = edges.flatMap((edge) => {
      if (!edge.a || !edge.b || edge.a === edge.b || kept.has(edge)) return [];
      const [da, db] = [degree(edge.a), degree(edge.b)];
      const joint = da > 1 && db === 1 ? edge.a : db > 1 && da === 1 ? edge.b : null;
      return joint && length(edge.points) < 4.5 * joint.r + 1 ? [{ edge, joint, size: length(edge.points) }] : [];
    });
    if (twigs.length > 0) {
      const { edge, joint } = twigs.reduce((p, q) => (q.size < p.size ? q : p));
      const tip = edge.a === joint ? edge.points.at(-1)! : edge.points[0]!;
      const rest = edges.filter((e) => e !== edge);
      // Uzunca dal köşe değil, harfin ayağıdır (`d`, `a`).
      const turned = length(edge.points) < 2.2 * joint.r + 1 ? turnAt(rest, joint, tip, ink) : null;
      // Kavşağın mürekkebinden dışarı taşmayan dal yalnızca kenar pürüzüdür; taşan dal harfin gerçek bir parçasıdır (`t`, `f`).
      const sticksOut = Math.hypot(tip[0] - joint.x, tip[1] - joint.y) + tip[2] - joint.r > 0.7 * joint.r;
      if (turned) edges = turned;
      else if (sticksOut) kept.add(edge);
      else edges = fuse(rest);
      again = true;
      continue;
    }
    const bridge = edges.find((e) => e.a && e.b && e.a !== e.b && degree(e.a) > 2 && degree(e.b) > 2 && length(e.points) < 1.9 * Math.max(e.a.r, e.b.r) + 1);
    if (bridge) {
      const [a, b] = [bridge.a!, bridge.b!];
      Object.assign(a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: Math.max(a.r, b.r, length(bridge.points) / 2) });
      edges = edges.filter((e) => e !== bridge);
      for (const e of edges) {
        if (e.a === b) e.a = a;
        if (e.b === b) e.b = a;
      }
      again = true;
    }
  }
  return edges;
}

/**
 * Sivri köşede (`Z`, `∧`) iki çizginin mürekkebi birleşir ve iskelet köşeye ortadan tek dal uzatır.
 * Kalem ise bir çizgiyle köşeye gitmiş, öbürüyle dönmüştür; yol köşenin ucundan geçirilir.
 */
function turnAt(edges: Edge[], joint: Node, tip: Point, ink: Ink): Edge[] | null {
  const touching = edges.filter((e) => e.a === joint || e.b === joint);
  if (touching.length !== 2 || touching[0]!.a === touching[0]!.b || touching[1]!.a === touching[1]!.b) return null;
  // Köşeden dışarı taşmayan diken yalnızca kenar pürüzüdür.
  if (Math.hypot(tip[0] - joint.x, tip[1] - joint.y) + tip[2] < 1.25 * joint.r) return null;
  const [first, second] = touching.map((e) => (e.b === joint ? e : flip(e))) as [Edge, Edge];
  const away = (e: Edge) => {
    const from = (p: Point) => Math.hypot(p[0] - joint.x, p[1] - joint.y);
    const at = e.points.findLast((p) => from(p) > 3 * joint.r) ?? e.points[0]!;
    return [(at[0] - joint.x) / (from(at) || 1), (at[1] - joint.y) / (from(at) || 1)] as const;
  };
  const [p, q] = [away(first), away(second)];
  const reach = Math.hypot(tip[0] - joint.x, tip[1] - joint.y);
  const [dx, dy] = [(tip[0] - joint.x) / reach, (tip[1] - joint.y) / reach];
  if (p[0] * q[0] + p[1] * q[1] < -0.25 || p[0] * dx + p[1] * dy > -0.35 || q[0] * dx + q[1] * dy > -0.35) return null;
  // Birleşik bölgedeki iskelet iki çizginin ortasındadır, ikisine de ait değildir.
  const own = (e: Edge) => {
    const last = e.points.findLastIndex((p) => Math.hypot(p[0] - joint.x, p[1] - joint.y) > 1.3 * joint.r);
    return e.points.slice(0, Math.max(1, last + 1));
  };
  const points = [...own(first), stretch(tip, joint, joint.r * 0.85, ink), ...own(second).reverse()];
  return [...edges.filter((e) => !touching.includes(e)), { a: first.a, b: second.a, points }];
}

/** Diken silinince iki kenarlı kalan düğüm artık kavşak değildir; kenarları birleşir. */
function fuse(edges: Edge[]): Edge[] {
  for (const node of new Set(edges.flatMap((e) => [e.a, e.b]))) {
    if (!node) continue;
    const touching = edges.filter((e) => e.a === node || e.b === node);
    if (touching.length !== 2 || touching.some((e) => e.a === e.b)) continue;
    const [first, second] = touching as [Edge, Edge];
    const head = first.b === node ? first : flip(first);
    const tail = second.a === node ? second : flip(second);
    edges = [...edges.filter((e) => e !== first && e !== second), { a: head.a, b: tail.b, points: [...head.points, ...tail.points.slice(1)] }];
  }
  return edges;
}

/** İnceltme çizginin ucunu da yer. Uç, `from` noktasından uzağa doğru, kalemin gerçekten durduğu yere kadar uzatılır. */
function stretch(end: Point, from: { x: number; y: number }, half: number, ink: Ink): Point {
  const size = Math.hypot(end[0] - from.x, end[1] - from.y);
  if (size < 1) return end;
  const [dx, dy] = [(end[0] - from.x) / size, (end[1] - from.y) / size];
  let reach = 0;
  while (reach < 6 * half && ink(end[0] + dx * (reach + 0.5), end[1] + dy * (reach + 0.5))) reach += 0.5;
  // Yuvarlak uçlu kalem, mürekkebin bittiği yerin yarı kalınlık kadar gerisinde durmuştur.
  const more = reach - half;
  return more > 0.5 ? [end[0] + dx * more, end[1] + dy * more, half] : end;
}

function extend(edges: Edge[], ink: Ink) {
  const count = new Map<Node, number>();
  for (const e of edges) for (const n of [e.a, e.b]) if (n) count.set(n, (count.get(n) ?? 0) + 1);
  for (const e of edges) {
    if (e.a === e.b) continue;
    for (const [node, atStart] of [[e.a, true], [e.b, false]] as const) {
      if (!node || count.get(node) !== 1) continue;
      const points = atStart ? e.points : [...e.points].reverse();
      const [x, y] = points[0]!;
      const half = points[Math.min(points.length - 1, Math.ceil(2 * node.r) + 2)]![2];
      const from = points.find((p) => Math.hypot(p[0] - x, p[1] - y) > 2.5 * half) ?? points.at(-1)!;
      const end = stretch(points[0]!, { x: from[0], y: from[1] }, half, ink);
      if (end === points[0]) continue;
      if (atStart) e.points.unshift(end);
      else e.points.push(end);
    }
  }
}

const flip = (e: Edge): Edge => ({ a: e.b, b: e.a, points: [...e.points].reverse() });

/** Kavşaklarda birbirinin devamı olan çizgileri tek kalem hareketi yapar. */
function join(edges: Edge[]): Point[][] {
  // Kavşağın içindeki iskelet yamulur; o bölüm atılır, çizgi iki yakadan düz bağlanır.
  const ends = new Map<Node, { edge: Edge; atStart: boolean; dx: number; dy: number }[]>();
  const degree = new Map<Node, number>();
  for (const e of edges) for (const n of [e.a, e.b]) if (n) degree.set(n, (degree.get(n) ?? 0) + 1);
  const trimmed = new Map<Edge, Point[]>();
  for (const e of edges) {
    let points = e.points;
    const outside = (n: Node) => (p: Point) => Math.hypot(p[0] - n.x, p[1] - n.y) > 1.15 * n.r;
    if (e.a && degree.get(e.a)! > 2) {
      const from = points.findIndex(outside(e.a));
      points = from < 0 ? points.slice(-1) : points.slice(from);
    }
    if (e.b && degree.get(e.b)! > 2) {
      const to = points.findLastIndex(outside(e.b));
      points = to < 0 ? points.slice(0, 1) : points.slice(0, to + 1);
    }
    trimmed.set(e, points);
    for (const atStart of [true, false]) {
      const node = atStart ? e.a : e.b;
      if (!node || degree.get(node)! < 3) continue;
      // Çizginin kavşaktan çıkış yönü, kavşağın biraz ötesindeki noktaya bakılarak bulunur.
      const reach = 2.5 * node.r + 3;
      const list = atStart ? points : [...points].reverse();
      const far = list.find((p) => Math.hypot(p[0] - node.x, p[1] - node.y) > reach) ?? list.at(-1)!;
      const size = Math.hypot(far[0] - node.x, far[1] - node.y) || 1;
      if (!ends.has(node)) ends.set(node, []);
      ends.get(node)!.push({ edge: e, atStart, dx: (far[0] - node.x) / size, dy: (far[1] - node.y) / size });
    }
  }

  type End = { edge: Edge; atStart: boolean };
  const partner = new Map<string, End>();
  const ids = new Map(edges.map((e, i) => [e, i]));
  const key = (e: End) => `${ids.get(e.edge)}${e.atStart ? 'a' : 'b'}`;
  for (const list of ends.values()) {
    const pairs = list.flatMap((p, i) => list.slice(i + 1).map((q) => ({ p, q, straight: -(p.dx * q.dx + p.dy * q.dy) })));
    pairs.sort((a, b) => b.straight - a.straight);
    for (const { p, q, straight } of pairs) {
      // 75 dereceden fazla dönen iki çizgi ayrı kalem hareketi sayılır.
      if (straight < 0.25) break;
      if (partner.has(key(p)) || partner.has(key(q))) continue;
      partner.set(key(p), q);
      partner.set(key(q), p);
    }
  }

  const strokes: Point[][] = [];
  const done = new Set<Edge>();
  const walk = (start: End) => {
    const out: Point[] = [];
    const center = (e: End) => {
      const node = e.atStart ? e.edge.a : e.edge.b;
      // Kavşakta biten çizgi, kavşağın ortasına kadar uzanır.
      if (node && degree.get(node)! > 2) out.push([node.x, node.y, (trimmed.get(e.edge)!.at(0)![2] + trimmed.get(e.edge)!.at(-1)![2]) / 2]);
    };
    center(start);
    for (let end: End | undefined = start; end && !done.has(end.edge); ) {
      done.add(end.edge);
      const points = trimmed.get(end.edge)!;
      out.push(...(end.atStart ? points : [...points].reverse()));
      const exit: End = { edge: end.edge, atStart: !end.atStart };
      const next = partner.get(key(exit));
      if (!next || done.has(next.edge)) {
        if (!next) center(exit);
        else out.push(out[0]!);
        break;
      }
      end = next;
    }
    strokes.push(out);
  };
  // Önce açık uçlardan başlanır; geriye yalnızca kapalı döngüler kalır.
  for (const edge of edges) for (const atStart of [true, false]) if (!done.has(edge) && !partner.has(key({ edge, atStart }))) walk({ edge, atStart });
  for (const edge of edges) if (!done.has(edge)) walk({ edge, atStart: true });
  return strokes;
}

/** Kalem çoğunlukla soldan sağa, yukarıdan aşağı gider. Köksüz bilgi olduğu için yalnızca yön tahmin edilir. */
function orient(points: Point[]): Point[] {
  const [first, last] = [points[0]!, points.at(-1)!];
  const [dx, dy] = [last[0] - first[0], last[1] - first[1]];
  if (Math.hypot(dx, dy) < 2 && points.length > 8) {
    // Kapalı halka tepeden başlar ve başladığı yeri biraz geçer.
    const ring = points.slice(0, -1);
    let top = 0;
    ring.forEach((p, i) => p[1] < ring[top]![1] && (top = i));
    const turned = [...ring.slice(top), ...ring.slice(0, top)];
    return [...turned, ...turned.slice(0, Math.ceil(turned[0]![2]) + 1)];
  }
  return dx > 0.35 * Math.abs(dy) || (Math.abs(dx) <= 0.35 * Math.abs(dy) && dy > 0) ? points : [...points].reverse();
}
