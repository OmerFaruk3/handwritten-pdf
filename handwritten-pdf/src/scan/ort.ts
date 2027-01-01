import type { InferenceSession, Tensor as OrtTensor } from 'onnxruntime-web';
import type { Run, Tensor } from './infer.ts';
import type { ModelName } from './models.ts';

/** Çalıştırıcının kullandığımız kısmı. Site ile betikler aynı kitaplığın ayrı derlemelerini verir. */
export interface Runtime {
  InferenceSession: { create(model: Uint8Array, options: InferenceSession.SessionOptions): Promise<InferenceSession> };
  Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => OrtTensor;
}

/** Modelleri ilk istendiklerinde açar; açılan model bellekte kalır. */
export function createRun(ort: Runtime, load: (name: ModelName) => Promise<Uint8Array>): Run {
  const sessions = new Map<ModelName, Promise<InferenceSession>>();
  // Çalıştırıcı aynı anda iki soruyu karıştırabiliyor; sorular sırayla sorulur.
  let turn: Promise<unknown> = Promise.resolve();
  return async (model, feeds) => {
    let session = sessions.get(model);
    if (!session) sessions.set(model, (session = load(model).then((data) => ort.InferenceSession.create(data, { logSeverityLevel: 4 }))));
    const input = Object.fromEntries(Object.entries(feeds).map(([name, t]) => [name, new ort.Tensor(t.type as 'float32', t.data as Float32Array, t.dims)]));
    const opened = await session;
    const answer = turn.then(() => opened.run(input));
    turn = answer.catch(() => {});
    return (await answer) as unknown as Record<string, Tensor>;
  };
}
