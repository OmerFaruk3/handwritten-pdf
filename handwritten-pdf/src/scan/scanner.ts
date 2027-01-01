import type { Color } from './image.ts';
import type { Reader } from './infer.ts';
import type { ModelName } from './models.ts';
import type { ReadPage } from './read.ts';
import type { FromWorker, Question, ToWorker } from './worker.ts';
import ScanWorker from './worker.ts?worker';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

/** Sayfaları okuyan işçi takımı. */
export interface Scanner {
  /** Aynı anda kaç sayfa verilmeli; ikincisi temizlenirken birincinin formülleri okunur. */
  width: number;
  read(image: Color, onProgress: (share: number) => void): Promise<ReadPage>;
  close(): void;
}

/** Her model işçisi yüzlerce MB bellek tutar; telefonda ve belleği az bilgisayarda tek işçi çalışır. */
function teamSize(): number {
  const { deviceMemory = 8 } = navigator as { deviceMemory?: number };
  if (matchMedia('(pointer: coarse)').matches || deviceMemory <= 4) return 1;
  return Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
}

interface Job {
  id: number;
  question: Question;
}

export async function createScanner(files: Record<ModelName, Blob>): Promise<Scanner> {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error(`Çalıştırıcı inmedi: ${response.status}`);
  const wasm = await response.blob();
  const pages = new Map<number, { resolve: (page: ReadPage) => void; reject: (error: Error) => void; onProgress: (share: number) => void }>();
  const queue: Job[] = [];
  let last = 0;

  const fail = (error: Error) => {
    for (const { reject } of pages.values()) reject(error);
    pages.clear();
  };
  const start = (listen: (message: FromWorker) => void) => {
    const worker = new ScanWorker();
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => listen(data);
    worker.onerror = (event) => fail(new Error(event.message || 'Okuma işçisi durdu'));
    return worker;
  };
  const send = (worker: Worker, message: ToWorker, transfer: Transferable[] = []) => worker.postMessage(message, transfer);

  const reader = start((message) => {
    if (message.type === 'question') {
      queue.push({ id: message.id, question: message.question });
      share();
      return;
    }
    const page = pages.get(message.id);
    if (!page) return;
    if (message.type === 'progress') page.onProgress(message.share);
    else {
      pages.delete(message.id);
      if (message.error === undefined) page.resolve(message.result as ReadPage);
      else page.reject(new Error(message.error));
    }
  });

  const team = Array.from({ length: teamSize() }, () => {
    const member = {
      busy: false,
      worker: start((message) => {
        if (message.type !== 'done') return;
        member.busy = false;
        send(reader, { type: 'answer', id: message.id, result: message.result, ...(message.error !== undefined && { error: message.error }) });
        share();
      }),
    };
    send(member.worker, { type: 'setup', wasm, files });
    return member;
  });

  /** Büyük iki model birer işçide açılır; bellekte çoğalmaz. Öbür sorular boştakine gider. */
  const mayAsk = (member: number, kind: keyof Reader) => (kind === 'regions' ? member === 0 : kind === 'formulas' ? member === 1 % team.length : true);
  const share = () => {
    team.forEach((member, i) => {
      if (member.busy) return;
      const own = queue.findIndex((job) => (job.question.kind === 'regions' || job.question.kind === 'formulas') && mayAsk(i, job.question.kind));
      const at = own >= 0 ? own : queue.findIndex((job) => mayAsk(i, job.question.kind));
      if (at < 0) return;
      const [job] = queue.splice(at, 1);
      member.busy = true;
      send(member.worker, { type: 'question', ...job! }, [job!.question.image.data.buffer as ArrayBuffer]);
    });
  };

  return {
    width: team.length > 1 ? 2 : 1,
    read: (image, onProgress) =>
      new Promise((resolve, reject) => {
        const id = ++last;
        pages.set(id, { resolve, reject, onProgress });
        send(reader, { type: 'page', id, image }, [image.data.buffer as ArrayBuffer]);
      }),
    close: () => {
      reader.terminate();
      for (const { worker } of team) worker.terminate();
      fail(new DOMException('Okuma durduruldu', 'AbortError'));
    },
  };
}
