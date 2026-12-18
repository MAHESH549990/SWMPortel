import { useEffect, useState } from 'react';
import { apiGet, apiMutate } from './api.js';
import './admin-broadcast.css';

const root = '/api/v1/admin/broadcast';
const initial = { audience:'selected', clientIds:[], channel:'portal', destination:'account', subject:'', body:'', link:'dashboard' };
const destinations = { dashboard:'Workspace overview', profile:'Company profile', documents:'Statutory documents',
  disclosures:'Waste disclosures', pickups:'Daily waste log and pickups', evidence:'Documentary evidence' };
const time = stamp => new Intl.DateTimeFormat('en-IN', {dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Kolkata'}).format(new Date(stamp))+' IST';

function usePage(path, refresh) {
  const [result,setResult] = useState({});
  useEffect(()=>{
    let active=true;
    if (path) apiGet(path).then(({data})=>{
      if (active) setResult({path,refresh,data});
    }).catch(error=>{ if (active) setResult({path,refresh,error:error.message}); });
    return ()=>{active=false;};
  },[path,refresh]);
  return result.path===path && result.refresh===refresh ? result : {};
}

function Pages({page,more,onChange}) {
  if (!more && page===1) return null;
  return <div className="notice-actions">
    <button type="button" className="button button-outline" disabled={page===1} onClick={()=>onChange(page-1)}>Previous</button>
    <span>Page {page}</span>
    <button type="button" className="button button-outline" disabled={!more} onClick={()=>onChange(page+1)}>Next</button>
  </div>;
}

function DeliveryLog({revision}) {
  const [page,setPage]=useState(1);
  const [detail,setDetail]=useState(null);
  const [refresh,setRefresh]=useState(0);
  const {data,error}=usePage(root+'/history?page='+page,refresh+revision);
  const delivery=usePage(detail && root+'/history/'+detail.id+'?page='+detail.page,refresh+revision);
  return <section className="notice-log" aria-label="Delivery history">
    <div className="notice-actions"><h3>Delivery history</h3>
      <button type="button" className="button button-outline" onClick={()=>setRefresh(n=>n+1)}>Refresh history</button></div>
    <p>Accepted means the email provider took the message. Inbox delivery is unconfirmed.</p>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p>Loading history…</p>}
    {data && !data.notices.length && <p>No confirmed notices yet.</p>}
    {data?.notices.map(row=><div key={row.id} className="notice-history-row">
      <button type="button" className="notice-history-button" aria-expanded={detail?.id===row.id}
        onClick={()=>setDetail(detail?.id===row.id ? null : {id:row.id,page:1})}>
        <span><b>{row.subject || 'Client notice'}</b><small>{time(row.createdAt)} · {row.sender}</small></span>
        <span>{row.portalCount} portal · {row.emailCount} email</span>
      </button>
      {detail?.id===row.id && <div className="notice-detail">
        {delivery.error && <p role="alert">{delivery.error}</p>}
        {!delivery.data && !delivery.error && <p>Checking delivery…</p>}
        {delivery.data?.records.map(rec=><div key={rec.id}>
          <b>{rec.name}</b>
          {rec.portal && <span>Portal · {rec.portal}{rec.readAt && ' on '+time(rec.readAt)}</span>}
          {rec.email && <span>{rec.address} · {rec.email} · {rec.attempts} attempts{rec.acceptedAt && ' · '+time(rec.acceptedAt)}</span>}
          {rec.failure && <small>{rec.failure==='RECIPIENT_CHANGED'?'Address, verification, access or email consent changed.':'Email provider unavailable.'}</small>}
          {!rec.portal && !rec.email && <small>Delivery record unavailable</small>}
        </div>)}
        <Pages page={detail.page} more={delivery.data?.hasMore} onChange={next=>setDetail({...detail,page:next})}/>
      </div>}
    </div>)}
    <Pages page={page} more={data?.hasMore} onChange={next=>{ setDetail(null); setPage(next); }}/>
  </section>;
}

function Composer() {
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState({page:1,q:''});
  const [revision,setRevision]=useState(0);
  const {data,error:loadError}=usePage(root+'?page='+filter.page+'&q='+encodeURIComponent(filter.q),revision);
  const [draft,setDraft]=useState(initial);
  const [preview,setPreview]=useState(null);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  function edit(change) {
    setDraft(prev=>({...prev,...change}));
    setPreview(null); setConfirmed(false); setError(''); setMessage('');
  }
  useEffect(()=>{
    if (!preview) return;
    const timer=setTimeout(()=>{
      setPreview(null); setConfirmed(false); setError('Preview expired. Review the recipients again.');
    },Math.max(0,preview.ticket.expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[preview]);
  async function submit(send) {
    if (busy || (send && (!preview || !confirmed))) return;
    setBusy(true); setError(''); setMessage(''); setConfirmed(false);
    try {
      if (send) {
        const result=await apiMutate(root+'/send','POST',{draft,ticket:preview.ticket,confirm:true});
        setMessage(result.message); setDraft(initial); setPreview(null); setRevision(n=>n+1);
      } else {
        const result=await apiMutate(root+'/preview','POST',draft);
        setPreview(result.data);
      }
    } catch (caught) {
      setPreview(null);
      setError(caught.message+(send?' Check delivery history before trying again.':''));
    } finally {setBusy(false);}
  }
  const selected=draft.clientIds;
  const portal=draft.channel==='portal';
  const disallow=!data || !draft.subject.trim() || !draft.body.trim() || (draft.audience==='selected' && !selected.length);
  return <div className="notice-content">
    <fieldset disabled={busy}>
      <legend>Choose recipients</legend>
      <div className="notice-fields">
        <label>Audience<select value={draft.audience} onChange={e=>edit({audience:e.target.value,clientIds:[]})}>
          <option value="selected">Selected clients</option><option value="all">All active clients</option>
        </select></label>
        <label>Delivery<select value={draft.channel} onChange={e=>edit({channel:e.target.value,destination:'account'})}>
          <option value="portal">Portal only</option><option value="email" disabled={!data?.emailEnabled}>Email only</option>
          <option value="both" disabled={!data?.emailEnabled}>Portal and email</option>
        </select></label>
        {!portal && <label>Verified address<select value={draft.destination} onChange={e=>edit({destination:e.target.value})}>
          <option value="account">Account email</option><option value="primary">Approved primary contact</option>
        </select></label>}
      </div>
      {loadError && <p role="alert">{loadError} <button type="button" className="button button-outline" onClick={()=>setRevision(n=>n+1)}>Retry</button></p>}
      {draft.audience==='selected' && <>
        <form className="notice-actions" onSubmit={e=>{e.preventDefault();setFilter({q:search.trim(),page:1});}}>
          <label>Client name or email<input type="search" maxLength={120} value={search} onChange={e=>setSearch(e.target.value)}/></label>
          <button className="button button-outline">Search</button>
          <button type="button" className="button button-outline" disabled={!selected.length} onClick={()=>edit({clientIds:[]})}>Clear selection ({selected.length})</button>
        </form>
        <div className="notice-client-list">
          {!data && !loadError && <p>Loading clients…</p>}
          {data && !data.clients.length && <p>No active clients match.</p>}
          {data?.clients.map(row=>{
            const checked=selected.includes(row.id);
            const address=draft.destination==='primary'? row.primary : row.verified && row.email;
            return <label className="notice-check" key={row.id}>
              <input type="checkbox" checked={checked} disabled={!checked && selected.length>=500}
                onChange={()=>edit({clientIds:checked?selected.filter(id=>id!==row.id):[...selected,row.id]})}/>
              <span><b>{row.name}</b><small>{row.email}</small>
                {!portal && <small>{!row.optedIn?'Email consent off':!address?'No verified address':'Email to '+address}</small>}</span>
            </label>;
          })}
        </div>
        <Pages page={filter.page} more={data?.hasMore} onChange={page=>setFilter({...filter,page})}/>
      </>}
      <h3>Write a notice</h3>
      <label>Subject<input maxLength={160} value={draft.subject} onChange={e=>edit({subject:e.target.value})}/></label>
      <label>Message<textarea aria-label="Message" maxLength={1000} rows={4} value={draft.body} onChange={e=>edit({body:e.target.value})}/></label>
      <label>Open after sign-in<select value={draft.link} onChange={e=>edit({link:e.target.value})}>
        {Object.entries(destinations).map(([key,value])=><option key={key} value={key}>{value}</option>)}
      </select></label>
      <button type="button" className="button button-outline" disabled={disallow} onClick={()=>submit(false)}>Preview notice</button>
      {preview && <div className="notice-preview">
        <h3>Review {preview.clients} {preview.clients===1?'client':'clients'}</h3>
        <p>{preview.portalCount} portal · {preview.emailCount} email · Preview valid until {time(preview.ticket.expires)}</p>
        {preview.excluded>0 && <p className="notice-exclusion">Email skipped for {preview.excluded} clients without consent or a verified address.</p>}
        <div className="notice-copy"><strong>{draft.subject.trim()}</strong><p>{draft.body.trim()}</p><small>Opens {destinations[draft.link]}</small></div>
        <details><summary>View recipients{preview.clients>25?' (first 25)':''}</summary>
          {preview.sample.map(row=><p key={row.id}>{row.name} · {row.to||'Portal only'}</p>)}
        </details>
        <label className="notice-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
          I confirm the message and recipients.</label>
        <button type="button" className="button button-green" disabled={!confirmed} onClick={()=>submit(true)}>Send notice</button>
      </div>}
    </fieldset>
    {busy && <p role="status">Processing notice…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    <DeliveryLog key={revision} revision={revision}/>
  </div>;
}

export default function AdminBroadcast() {
  const [started,setStarted]=useState(false);
  return <details className="client-notices" onToggle={event=>{if(event.currentTarget.open)setStarted(true);}}>
    <summary>Client notices</summary>
    {started && <Composer/>}
  </details>;
}
