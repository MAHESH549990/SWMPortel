import { createReadStream, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Keep worker scripts, the selected WASM variant and language data on this
// origin. Only the recognition button requests the OCR assets.
const files = new Map([
  ['worker.min.js','tesseract.js/dist/worker.min.js'],
  ['eng.traineddata.gz','@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ...['','-simd','-relaxedsimd'].map(suffix=>{
    const file='tesseract-core'+suffix+'-lstm.wasm.js';
    return [file,'tesseract.js-core/'+file];
  }),
].map(([name,path])=>['document-tools/'+name,fileURLToPath(new URL('../node_modules/'+path,import.meta.url))]));

export function documentTools() {
  return {
    name:'swm-document-tools',
    generateBundle() {
      for (const [fileName,source] of files) this.emitFile({type:'asset',fileName,source:readFileSync(source)});
    },
    configureServer(server) {
      server.middlewares.use((req,res,next)=>{
        const path=req.url?.split('?')[0].slice(1);
        const source=files.get(path);
        if (!source) return next();
        res.setHeader('Content-Type',path.endsWith('.js')?'application/javascript':'application/gzip');
        createReadStream(source).on('error',next).pipe(res);
      });
    },
  };
}
