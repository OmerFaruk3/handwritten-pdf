import { cpSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// pdf.js, PDF'e gömülmemiş fontları ve bazı resimleri bu dosyalarla açar.
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync(`node_modules/pdfjs-dist/${dir}`, `public/pdfjs/${dir}`, { recursive: true });
}

export default defineConfig({
  // Göreli adres: site hem kök adreste hem de GitHub Pages alt adresinde çalışır.
  base: './',
  plugins: [react()],
  // Taranmış sayfayı okuyan işçi, çalıştırıcıyı modül olarak yükler.
  worker: { format: 'es' },
});
