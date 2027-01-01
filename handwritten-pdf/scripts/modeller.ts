// Taranmış PDF modellerini Node'da çalıştırır; dosyaları ilk kullanımda .modeller/ klasörüne indirir.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
import type { Run } from '../src/scan/infer.ts';
import { MODELS, type ModelName } from '../src/scan/models.ts';
import { createRun } from '../src/scan/ort.ts';

const DIR = new URL('../.modeller/', import.meta.url);

async function load(name: ModelName): Promise<Uint8Array> {
  const file = new URL(`${name}.onnx`, DIR);
  const { url, sha256 } = MODELS[name];
  if (!existsSync(file)) {
    console.error(`${name} indiriliyor`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    const data = new Uint8Array(await response.arrayBuffer());
    if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error(`${name}: dosya beklenenden farklı`);
    mkdirSync(DIR, { recursive: true });
    writeFileSync(file, data);
  }
  return readFileSync(file);
}

export function nodeRun(threads: number): Run {
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = threads;
  return createRun(ort, load);
}
