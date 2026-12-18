import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiGet, apiMutate } from './api.js';
import { openSource, recognizeScan } from './document-reader.js';
import './document-preview.css';

const labels={pdf:'PDF text',ocr:'English OCR',manual:'Manual transcription',unreadable:'Needs manual review'};

function Reader({doc,admin,close}) {
  const dialog=useRef(null);
  const canvas=useRef(null);
  const scan=useRef(null);
  const [source,setSource]=useState(null);
  const [page,setPage]=useState(1);
  const [zoom,setZoom]=useState(1);
  const [saved,setSaved]=useState(null);
  const [method,setMethod]=useState('manual');
  const [text,setText]=useState('');
  const [dirty,setDirty]=useState(false);
  const [checked,setChecked]=useState(false);
  const [partial,setPartial]=useState(false);
  const [progress,setProgress]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [drawn,setDrawn]=useState(false);
  const path='/api/v1/document-files/'+doc.id;
  const editable=admin && doc.status==='pending_review';
  const scanning=progress!==null;

  useEffect(()=>{
    if (!dialog.current.open) dialog.current.showModal();
    const controller=new AbortController();
    openSource(path,controller.signal).then(value=>{
      if (!controller.signal.aborted) setSource(value);
    }).catch(()=>{
      // An unreadable or password-protected PDF can still be returned for
      // correction. The server checks the original before accepting any note.
      if (!controller.signal.aborted) setSource({pages:1,draw:async()=>{throw new Error('Manual review required');}});
    });
    return ()=>{controller.abort();scan.current?.abort();};
  },[path]);

  useEffect(()=>{
    if (!source) return;
    const controller=new AbortController();
    const {signal}=controller;
    setDrawn(false);setSaved(null);setText('');setChecked(false);setPartial(false);
    setError('');setMessage('');setZoom(1);setDirty(false);
    const render=source.draw(page,canvas.current,signal).then(value=>{
      if (!signal.aborted) setDrawn(true);
      return value;
    });
    Promise.allSettled([render,apiGet(path+'/reading?page='+page)]).then(([output,stored])=>{
      if (signal.aborted) return;
      if (stored.status==='rejected') {
        setError('Saved text could not be checked. Reopen this document before editing.');
        return;
      }
      const reading=stored.value.data;
      setSaved(reading);
      if (output.status==='rejected') {
        setError('Could not draw this page. Check the original manually or request a clearer file.');
      }
      if (reading.version) {
        setMethod(reading.method);
        setText(reading.text);
      } else {
        setText(output.value?.text||'');
        setMethod(output.status==='rejected'?'unreadable':output.value?.text?'pdf':'manual');
        setPartial(Boolean(output.value?.partial));
      }
    });
    return ()=>controller.abort();
  },[source,page,path]);

  function navigate(next) {
    if (busy || (dirty && !window.confirm('Discard the unsaved text on this page?'))) return;
    scan.current?.abort();
    if (!next) close();
    else {setProgress(null);setPage(next);}
  }

  async function readScan() {
    if (!drawn || busy || scanning) return;
    if (text && !window.confirm('Replace the text in this view with an English OCR draft? Saved versions will remain available.')) return;
    const controller=new AbortController();
    scan.current=controller;
    setProgress(0);setMessage('');setError('');
    try {
      const result=await recognizeScan(canvas.current,controller.signal,setProgress);
      if (controller.signal.aborted) return;
      if (!result.text) {
        setMessage('No words detected. Check the original manually.');
        return;
      }
      setText(result.text);setMethod('ocr');setPartial(result.partial);setChecked(false);
      setDirty(editable);
    } catch {
      if (!controller.signal.aborted) setError('Recognition unavailable. Check the original and enter the text manually.');
    } finally {
      if (scan.current===controller) {setProgress(null);scan.current=null;}
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!editable || !saved || !checked || busy || scanning) return;
    setBusy(true);setError('');setMessage('');
    try {
      const result=await apiMutate(path+'/reading','PUT',{
        page,method,text,checked,baseVersion:saved.version,
      });
      setSaved({...result.data,text});setDirty(false);setChecked(false);setMessage(result.message);
    } catch(err) { setError(err.message); }
    finally {setBusy(false);}
  }

  function changeMethod(next) {
    const reset=method==='unreadable' || next==='unreadable';
    if (reset && dirty && !window.confirm('Clear the current draft and change the review status?')) return;
    if (reset) {setText('');setPartial(false);}
    setMethod(next);setDirty(true);setChecked(false);setMessage('');
  }
  return <dialog ref={dialog} className="document-reader" aria-label="Private document preview"
    onCancel={e=>{e.preventDefault();navigate(null);}}>
    <header>
      <div><strong>{doc.document_name}</strong><small>{doc.document_type} · Version {doc.version}</small></div>
      <button type="button" onClick={()=>navigate(null)} disabled={busy}>Close</button>
    </header>
    <section className="reader-toolbar">
      {source?.pages>1 && <>
        <button type="button" disabled={page===1 || busy || scanning} onClick={()=>navigate(page-1)}>Previous</button>
        <span>Page {page} of {source.pages}</span>
        <button type="button" disabled={page>=source.pages || busy || scanning} onClick={()=>navigate(page+1)}>Next</button>
      </>}
      {drawn && <button type="button" onClick={()=>setZoom(zoom===1?2:1)}>{zoom===1?'Zoom in':'Fit width'}</button>}
      <a href={path} download>Download original</a>
    </section>
    <div className="reader-panels">
      <div className="reader-sheet" tabIndex={0} aria-label="Source page" aria-busy={!drawn && !error}>
        {!drawn && <p role="status">{error?'Manual review needed':'Opening private file…'}</p>}
        <canvas key={page} hidden={!drawn} ref={canvas} style={{width:(zoom*100)+'%'}} aria-label={'Document page '+page}/>
      </div>
      <section className="reader-notes">
        {error && <p role="alert">{error}</p>}
        {message && <p className="reader-result" role="status">{message}</p>}
        {saved && <>
          <strong>{labels[method]}{saved.version>0 && !dirty && method===saved.method?' · Saved v'+saved.version:''}</strong>
          {method==='unreadable' && <p role="status">{saved.method==='unreadable'
            ? 'Approval is on hold until this page is checked manually.'
            : 'This page needs manual review. Check the original or request a clearer copy.'}</p>}
          {!text && method!=='unreadable' && <p>No embedded text found. Read the scan or check the original manually.</p>}
          {drawn && (scanning
            ? <button type="button" onClick={()=>scan.current?.abort()}>Cancel scan · {progress}%</button>
            : <button type="button" disabled={busy} onClick={readScan}>Read English scan</button>)}
          <small>Recognition runs on this device. Check every date against the original.</small>
          {partial && <p role="alert">Only the first 24,000 characters are shown. Review the full page before saving.</p>}
          {editable ? <form onSubmit={save}>
            <label>Source or review status
              <select value={method} disabled={busy||scanning} onChange={event=>changeMethod(event.target.value)}>
                {Object.entries(labels).filter(([key])=>key===method || key==='manual' || key==='unreadable')
                  .map(([key,label])=><option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label>{method==='unreadable'?'Reason for manual review':'Page text'}
              <textarea required maxLength={24000} rows={method==='unreadable'?3:9} value={text}
                disabled={busy||scanning} onChange={e=>{setText(e.target.value);setDirty(true);setChecked(false);setMessage('');}}/>
            </label>
            <label className="reader-check">
              <input type="checkbox" required checked={checked} disabled={busy||scanning} onChange={e=>setChecked(e.target.checked)}/>
              {method==='unreadable'?'I checked this page and it needs manual review.':'I compared this text with the original page.'}
            </label>
            <small>The client can see the saved text or review reason.</small>
            <button type="submit" disabled={!checked || !text.trim() || busy || scanning}>
              {busy?'Saving…':method==='unreadable'?'Flag for review':'Save checked text'}
            </button>
          </form> : text && <pre>{text}</pre>}
        </>}
      </section>
    </div>
  </dialog>;
}

export default function DocumentPreview({doc,admin=false}) {
  const [open,setOpen]=useState(false);
  return <>
    <button className="button button-outline" type="button" onClick={()=>setOpen(true)}>Preview</button>
    {open && createPortal(<Reader doc={doc} admin={admin} close={()=>setOpen(false)}/>,document.body)}
  </>;
}
