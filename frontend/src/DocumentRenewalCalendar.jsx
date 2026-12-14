import { useEffect, useState } from 'react';
import { apiGet } from './api.js';

const istDate = (date) => new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export default function DocumentRenewalCalendar({ revision }) {
  const [from,setFrom]=useState(()=>istDate(new Date()));
  const [to,setTo]=useState(()=>istDate(new Date(Date.now()+90*86400000)));
  const [query,setQuery]=useState(()=>({from,to,page:1}));
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    let active=true;
    setLoading(true); setError(''); setData(null);
    apiGet('/api/v1/admin/documents/calendar?'+new URLSearchParams(query)).then(result=>{
      if(active) setData(result.data);
    }).catch(err=>{if(active)setError(err.message || 'Calendar unavailable.');}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[query,revision]);
  function submit(event){
    event.preventDefault();
    if(from>to || (Date.parse(to)-Date.parse(from))/86400000>366){setError('Select a valid range of up to 366 days.');return;}
    setQuery({from,to,page:1});
  }
  return <section className="statutory-admin-section" aria-labelledby="renewal-calendar-heading">
    <div className="waste-toolbar"><div><span className="eyebrow">RENEWAL REGISTER · IST</span><h2 id="renewal-calendar-heading">Expiry and renewal calendar</h2><p>Approved expiry dates remain effective until a replacement is approved. Pending renewals are included even outside the selected expiry range.</p></div></div>
    <form onSubmit={submit} className="statutory-review-form">
      <label className="profile-field"><span>Expiry from</span><input type="date" required value={from} onChange={e=>setFrom(e.target.value)}/></label>
      <label className="profile-field"><span>Expiry through</span><input type="date" required min={from} value={to} onChange={e=>setTo(e.target.value)}/></label>
      <button className="button button-outline" disabled={loading}>Apply dates</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Loading renewal calendar…</p>}
    {!loading && data && <><p role="status">Page {data.page} · {data.documents.length} records · as of {data.today}</p>
      {data.documents.length===0 ? <p>No matching documents or renewal submissions.</p> : <div className="statutory-list">{data.documents.map(doc=><article className="statutory-card" key={doc.latest_id}>
        <div className="statutory-card-main"><div><span className="eyebrow">{doc.document_type}</span><h3>{doc.client_name}</h3><p>Approved expiry: {doc.approved_expiry || 'Not recorded'}</p><p>Submitted expiry: {doc.submitted_expiry || 'Not recorded'}</p><p>Latest review: {doc.latest_status.replaceAll('_',' ')} · {doc.renewalApplied?'Renewal reported':'No renewal reported'}</p></div><span className={'status-pill status-'+(doc.validity==='current'?'active':doc.validity==='expired'?'disabled':'pending')}>{doc.validity.replaceAll('_',' ')}</span></div>
        <a className="button button-outline" href={'/api/v1/document-files/'+doc.latest_id}>View latest private document</a>
      </article>)}</div>}
      <div className="statutory-admin-actions"><button type="button" className="button button-outline" disabled={data.page<=1} onClick={()=>setQuery(q=>({...q,page:q.page-1}))}>Previous</button><button type="button" className="button button-outline" disabled={!data.hasMore} onClick={()=>setQuery(q=>({...q,page:q.page+1}))}>Next</button></div>
    </>}
  </section>;
}
