/**
 * Taranmış sayfayı okuyan modeller. Büyük oldukları için sitede durmazlar: ilk taranmış PDF açılınca
 * kendi sayfalarından bir kez iner ve tarayıcıda saklanır. Sürüm ve özet sabittir, dosya sonradan değişemez.
 */
export type ModelName = 'regions' | 'formulas' | 'letters' | 'encoder' | 'decoder';

export interface ModelFile {
  url: string;
  bytes: number;
  sha256: string;
}

const at = (repo: string, commit: string, file: string) => `https://huggingface.co/${repo}/resolve/${commit}/${file}`;

export const MODELS: Record<ModelName, ModelFile> = {
  // PP-DocLayoutV4, Apache-2.0: paragraf, başlık, şekil, tablo ve formül bölgeleri.
  regions: { url: at('PaddlePaddle/PP-DocLayoutV4_onnx', 'beb3488e0d7f3a3610d5dc9c2277de8fbdf40d1c', 'inference.onnx'), bytes: 136832715, sha256: '47e158c877ba082674a00463e01a52aa84917f3ba5a2c77731688c85eb4b6e75' },
  // Pix2Text MFD 1.5, MIT: satır içi ve ayrı formüller.
  formulas: { url: at('breezedeus/pix2text-mfd-1.5', 'f470a885e0fca1d3d2bfa2a54991db7ae01f1861', 'pix2text-mfd-1.5.onnx'), bytes: 80311115, sha256: '40d4fc852d99bcbf25a9478897d2f49fbbb8f7fdd6569c088cd1c31386293bd7' },
  // PP-OCRv5 Latin, Apache-2.0: düz yazı satırları.
  letters: { url: at('PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx', '89d3a50e2c27e2e7cceeab0e944c25c807d5db4f', 'inference.onnx'), bytes: 8042023, sha256: '7888113072263cb471b93f66dd5e2ad70548dc526fa1ace760d0d973dd121498' },
  // Texo (FormulaNet), AGPL-3.0: formül resmini LaTeX'e çevirir.
  encoder: { url: at('alephpi/FormulaNet', 'b2668efe5112082846fde4d446b9bfaab3989533', 'onnx/encoder_model.onnx'), bytes: 54168561, sha256: 'fbd69cf63cf833db1e2ef40013d859b560671c1253278441a01bde4516b624ae' },
  decoder: { url: at('alephpi/FormulaNet', 'b2668efe5112082846fde4d446b9bfaab3989533', 'onnx/decoder_model_merged.onnx'), bytes: 25946299, sha256: '61d4e9e60e3caa62af3f28a15a22bc13567eb4e618c87917d9597461e54c46be' },
};

export const MODEL_NAMES = Object.keys(MODELS) as ModelName[];
export const TOTAL_BYTES = MODEL_NAMES.reduce((sum, name) => sum + MODELS[name].bytes, 0);
