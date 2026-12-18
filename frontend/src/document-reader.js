const pixelBudget=3_200_000;
const textLimit=24000;

function fit(canvas,width,height) {
  if (!(width>0 && height>0 && Number.isFinite(width*height))) throw new Error('Invalid page size');
  const scale=Math.min(2.3,2200/Math.max(width,height),Math.sqrt(pixelBudget/(width*height)));
  canvas.width=Math.max(1,Math.floor(width*scale));
  canvas.height=Math.max(1,Math.floor(height*scale));
  const context=canvas.getContext('2d',{alpha:false});
  context.fillStyle='white';
  context.fillRect(0,0,canvas.width,canvas.height);
  return {context,scale};
}

export function pageText(items) {
  let text='';
  for (const item of items) {
    if (typeof item.str!=='string') continue;
    text+=item.str+(item.hasEOL?'\n':' ');
    if (text.length>textLimit) break;
  }
  const normalized=text.replaceAll('\0','').trim();
  return {text:normalized.slice(0,textLimit),partial:normalized.length>textLimit};
}

export async function openSource(url,signal) {
  const response=await fetch(url,{credentials:'same-origin',redirect:'error',cache:'no-store',signal});
  if (!response.ok) throw new Error('Private document unavailable');
  const file=await response.blob();
  if (!file.size || file.size>10*1024*1024) throw new Error('Unsupported file size');
  signal.throwIfAborted();
  if (file.type==='application/pdf') {
    const [pdf,{default:workerSrc}]=await Promise.all([
      import('pdfjs-dist/build/pdf.mjs'),import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdf.GlobalWorkerOptions.workerSrc=workerSrc;
    const data=await file.arrayBuffer();
    signal.throwIfAborted();
    const loading=pdf.getDocument({data,enableXfa:false,useWasm:false,useWorkerFetch:false,
      isEvalSupported:false,maxImageSize:25_000_000,canvasMaxAreaInBytes:32_000_000,stopAtErrors:true});
    const destroy=()=>{loading.destroy().catch(()=>{});};
    signal.addEventListener('abort',destroy,{once:true});
    let document;
    try { document=await loading.promise; }
    catch(error) {signal.removeEventListener('abort',destroy);destroy();throw error;}
    return {
      pages:document.numPages,
      async draw(number,canvas,abort) {
        const page=await document.getPage(number);
        abort.throwIfAborted();
        const {width,height}=page.getViewport({scale:1});
        const {context,scale}=fit(canvas,width,height);
        const render=page.render({canvasContext:context,viewport:page.getViewport({scale}),
          annotationMode:pdf.AnnotationMode.DISABLE});
        const cancel=()=>render.cancel();
        abort.addEventListener('abort',cancel,{once:true});
        try {
          await render.promise;
          const content=await page.getTextContent().catch(()=>null);
          abort.throwIfAborted();
          return pageText(content?.items||[]);
        } finally {
          abort.removeEventListener('abort',cancel);
          page.cleanup();
        }
      },
    };
  }
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Unsupported image');
  const image=await createImageBitmap(file);
  if (signal.aborted) {image.close();signal.throwIfAborted();}
  signal.addEventListener('abort',()=>image.close(),{once:true});
  return {
    pages:1,
    async draw(_number,canvas) {
      const {context}=fit(canvas,image.width,image.height);
      context.drawImage(image,0,0,canvas.width,canvas.height);
      return {text:'',partial:false};
    },
  };
}

export async function recognizeScan(canvas,signal,onProgress) {
  const {createWorker}=await import('tesseract.js');
  const root=new URL('/document-tools',window.location.origin).href;
  signal.throwIfAborted();
  const creating=createWorker('eng',1,{
    workerPath:root+'/worker.min.js',corePath:root,langPath:root,
    cacheMethod:'none',workerBlobURL:false,
    logger:event=>{
      if (!signal.aborted && event.status==='recognizing text') onProgress(Math.round(event.progress*100));
    },
    errorHandler:()=>{},
  });
  let timer,stop;
  try {
    const cancelled=new Promise((_,reject)=>{
      stop=()=>reject(new Error('Recognition stopped'));
      signal.addEventListener('abort',stop,{once:true});
      timer=setTimeout(stop,90000);
    });
    const worker=await Promise.race([creating,cancelled]);
    signal.throwIfAborted();
    const {data}=await Promise.race([worker.recognize(canvas),cancelled]);
    return pageText([{str:data.text}]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort',stop);
    creating.then(worker=>worker.terminate()).catch(()=>{});
  }
}
