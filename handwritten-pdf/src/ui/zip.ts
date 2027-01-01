const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Dosyaları sıkıştırmadan tek zip'te toplar; resimler zaten sıkışıktır. */
export function zip(files: { name: string; data: Uint8Array<ArrayBuffer> }[]): Blob {
  const body: Uint8Array<ArrayBuffer>[] = [];
  const index: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  /** Sayı ve kaç bayt tuttuğu çiftlerinden başlık kurar. */
  const record = (fields: [value: number, bytes: 2 | 4][], tail: Uint8Array = new Uint8Array()) => {
    const head = fields.reduce((sum, [, n]) => sum + n, 0);
    const out = new Uint8Array(head + tail.length);
    const view = new DataView(out.buffer);
    let k = 0;
    for (const [value, bytes] of fields) {
      if (bytes === 2) view.setUint16(k, value, true);
      else view.setUint32(k, value, true);
      k += bytes;
    }
    out.set(tail, head);
    return out;
  };
  for (const { name, data } of files) {
    const label = new TextEncoder().encode(name);
    // 0x800: dosya adı UTF-8.
    const common: [number, 2 | 4][] = [[20, 2], [0x800, 2], [0, 2], [time, 2], [date, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [label.length, 2], [0, 2]];
    const head = record([[0x04034b50, 4], ...common], label);
    index.push(record([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]], label));
    body.push(head, data);
    at += head.length + data.length;
  }
  const size = index.reduce((sum, r) => sum + r.length, 0);
  const end = record([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2]]);
  return new Blob([...body, ...index, end], { type: 'application/zip' });
}
