import { useEffect, useState } from 'react';
import { apiGet, apiMutate, apiUpload } from './api.js';

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',
});
const labels={pending:'Awaiting review',verified:'Application verified',rejected:'Proof returned'};

export default function RenewalProof({item,admin,onSaved}) {
  const [open,setOpen]=useState(false);
  const [history,setHistory]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [decision,setDecision]=useState('');
  const path='/api/v1/document-renewals/'+item.id;

  useEffect(()=>{
    if (!open || !item.renewalId) return;
    let stopped=false;
    setError('');
    setHistory(null);
    apiGet(path).then(({data})=>{if (!stopped) setHistory(data);})
      .catch(err=>{if (!stopped) setError(err.message);});
    return ()=>{stopped=true;};
  },[open,path,item.renewalId]);

  const current=history?.[0];
  const changed=item.renewalId && history && (current?.id!==item.renewalId || current?.status!==item.renewalStatus);
  const canSubmit=!admin && (!item.renewalId || current?.status==='rejected');
  const canReview=admin && current?.status==='pending';
  async function save(event) {
    event.preventDefault();
    if (busy || changed) return;
    const form=new FormData(event.currentTarget);
    setBusy(true); setError('');
    try {
      let response;
      if (canSubmit) {
        const file=form.get('proof');
        if (!file?.size || file.size>10*1024*1024) throw new Error('Choose a file between 1 byte and 10 MB.');
        response=await apiUpload(path,file);
      } else if (canReview) {
        response=await apiMutate(path+'/'+item.renewalId+'/review','PATCH',{
          decision,remarks:form.get('remarks'),checkedProof:form.has('checkedProof'),
          pauseReminders:decision==='verified' && form.has('pauseReminders'),
        });
      } else return;
      onSaved(response.message);
    } catch(err) { setError(err.message); }
    finally { setBusy(false); }
  }
  if (admin && !item.renewalId) return null;
  return <section className="renewal-proof">
    <button type="button" className="text-button" disabled={busy} aria-expanded={open}
      onClick={()=>{setOpen(!open);setDecision('');setError('');}}>
      {open?'Close renewal':!item.renewalId?'Add renewal proof':admin && item.renewalStatus==='pending'?'Review renewal proof':'View renewal proof'}
    </button>
    {open && <>
      {error && <p role="alert">{error}</p>}
      {item.renewalId && !history && !error && <p role="status">Loading proof history…</p>}
      {changed && <p role="alert">This record changed. <button type="button" onClick={()=>onSaved('Calendar updated.')}>Refresh calendar</button></p>}
      {history?.map(entry=><section className="renewal-attempt" key={entry.id}>
        <strong>{labels[entry.status]}</strong>
        <span>{dateFormat.format(new Date(entry.submittedAt))} IST</span>
        <a href={path+'/'+entry.id+'/file'} download>Proof #{entry.attempt}</a>
        {entry.remarks && <p>Reviewer note · {entry.remarks}</p>}
      </section>)}
      {!changed && (canSubmit || canReview) && <form onSubmit={save}>
        {canSubmit ? <label>Renewal application or acknowledgement
          <input name="proof" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp"/>
          <small>PDF, JPG, PNG or WebP up to 10 MB. Only your account and administrators can access it.</small>
        </label> : <>
          <label className="renewal-check"><input name="checkedProof" type="checkbox" required/>I checked the latest proof against this certificate.</label>
          <label>Review decision
            <select value={decision} required onChange={e=>setDecision(e.target.value)}>
              <option value="">Choose a decision</option>
              <option value="verified">Verify the renewal application</option>
              <option value="rejected">Return for correction</option>
            </select>
          </label>
          <label>Reason shown to the client<textarea name="remarks" rows="2" maxLength={1000} required/></label>
          {decision==='verified' && <label className="renewal-check">
            <input name="pauseReminders" type="checkbox"/>Pause new expiry reminders for this version only.
          </label>}
        </>}
        <p>Filing a renewal leaves the original expiry date in effect.</p>
        <button type="submit" disabled={busy}>{busy?'Saving…':canSubmit?'Submit proof':'Save review'}</button>
      </form>}
    </>}
  </section>;
}
