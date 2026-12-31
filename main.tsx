import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { setWorker } from './pdf/open';
import './style.css';

setWorker(workerUrl);
createRoot(document.getElementById('root')!).render(<App />);
