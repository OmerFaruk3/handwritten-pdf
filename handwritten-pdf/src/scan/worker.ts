import * as ort from 'onnxruntime-web/wasm';
import type { Gray } from '../paper/image.ts';
import type { Color } from './image.ts';
import { readerOf, type Reader } from './infer.ts';
import type { ModelName } from './models.ts';
import { createRun } from './ort.ts';
import { readPage } from './read.ts';

/**
 * Aynı dosya iki işi görür. Sayfa işçisi sayfayı temizler, parçalara ayırır ve modellere sorulacakları
 * ana sayfaya yollar; model işçileri bu soruları yanıtlar. Böylece bütün çekirdekler çalışır, ekran donmaz.
 */
export type Question = { [K in keyof Reader]: { kind: K; image: Gray } }[keyof Reader];

export type ToWorker =
  | { type: 'setup'; wasm: Blob; files: Record<ModelName, Blob> }
  | { type: 'page'; id: number; image: Color }
  | { type: 'question'; id: number; question: Question }
  | { type: 'answer'; id: number; result?: unknown; error?: string };

export type FromWorker =
  | { type: 'progress'; id: number; share: number }
  | { type: 'question'; id: number; question: Question }
  /** Sayfanın ya da sorunun sonucu. */
  | { type: 'done'; id: number; result?: unknown; error?: string };

const port = self as unknown as {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

let reader: Reader | null = null;
let last = 0;
const waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();

const elsewhere = (kind: keyof Reader) => (image: Gray) =>
  new Promise<any>((resolve, reject) => {
    const id = ++last;
    waiting.set(id, { resolve, reject });
    // `cutOut` her soruya yeni görüntü üretir; sayfanın kendisi ise burada da gereklidir.
    const keep = kind === 'regions' || kind === 'formulas';
    port.postMessage({ type: 'question', id, question: { kind, image } }, keep ? [] : [image.data.buffer as ArrayBuffer]);
  });
const remote: Reader = { regions: elsewhere('regions'), formulas: elsewhere('formulas'), line: elsewhere('line'), formula: elsewhere('formula') };

const finish = (id: number, work: Promise<unknown>) =>
  work.then(
    (result) => port.postMessage({ type: 'done', id, result }),
    (error: unknown) => port.postMessage({ type: 'done', id, error: String(error) }),
  );

port.onmessage = ({ data }) => {
  if (data.type === 'setup') {
    const { files, wasm } = data;
    ort.env.logLevel = 'error';
    ort.env.wasm.numThreads = 1;
    reader = readerOf(createRun(ort, async (name) => {
        ort.env.wasm.wasmBinary ??= await wasm.arrayBuffer();
        return new Uint8Array(await files[name].arrayBuffer());
      }));
  } else if (data.type === 'page') {
    void finish(data.id, readPage(remote, data.image, (share) => port.postMessage({ type: 'progress', id: data.id, share })));
  } else if (data.type === 'question') {
    void finish(data.id, reader![data.question.kind](data.question.image));
  } else {
    const { resolve, reject } = waiting.get(data.id)!;
    waiting.delete(data.id);
    if (data.error === undefined) resolve(data.result);
    else reject(new Error(data.error));
  }
};
