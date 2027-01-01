import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { setWorker } from './open';

// Sitede PDF okuyan her bölüm bunu yükler; betikler ve testler işçisiz çalışır.
setWorker(workerUrl);
