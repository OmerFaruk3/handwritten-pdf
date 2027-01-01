import { appendFileSync, cpSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// pdf.js, PDF'e gömülmemiş fontları ve bazı resimleri bu dosyalarla açar.
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync(`node_modules/pdfjs-dist/${dir}`, `public/pdfjs/${dir}`, { recursive: true });
}

export default defineConfig(({ mode }) => ({
  // Göreli adres: site hem kök adreste hem de GitHub Pages alt adresinde çalışır.
  base: './',
  plugins: [
    react(),
    {
      name: 'lisanslar',
      // Kitaplık olmayan parçaların lisansları da aynı dosyaya girer.
      writeBundle: ({ dir }) => {
        for (const file of ['src/hand/LICENSE-ready.txt', 'src/scan/LICENSE-models.txt']) appendFileSync(`${dir}/licenses.txt`, `\n\n## ${file}\n\n${readFileSync(file, 'utf8')}`);
      },
    },
  ],
  // Taranmış sayfayı okuyan işçi, çalıştırıcıyı modül olarak yükler.
  worker: { format: 'es' },
  resolve: {
    // MathJax, kullanmadığımız varsayılan fontunu da (1 MB) beraberinde getirir; yerine zaten kullandığımız geçer.
    alias: { '#default-font/svg/default.js': '@mathjax/mathjax-tex-font/mjs/svg/default.js' },
  },
  build: {
    // Kullanılan kitaplıkların lisansları; sitenin altından bağlantı verilir.
    license: { fileName: 'licenses.txt' },
    // Tek dosyalık deneme sürümünde (`scripts/tek-dosya.ts`) kod parçalara ayrılmaz.
    ...(mode === 'tek-dosya' && { rolldownOptions: { output: { codeSplitting: false } } }),
    chunkSizeWarningLimit: 2000,
  },
}));
