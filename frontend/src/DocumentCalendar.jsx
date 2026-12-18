import { useEffect, useState } from 'react';
import { apiGet } from './api.js';
import DocumentRenewalCalendar from './DocumentRenewalCalendar.jsx';
import RenewalProof from './RenewalProof.jsx';
import './document-calendar.css';

const options = {
  month:'This month', expired:'Overdue', expiring:'Due within 90 days',
  renewal:'All renewal applications', pending:'Proof awaiting review', verified:'Verified applications', undated:'No expiry date',
};
const format = (date,options) => new Intl.DateTimeFormat('en-IN',{...options,timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
const fullDate = date => format(date,{day:'numeric',month:'short',year:'numeric'});
function shift(month,step) {
  const first=new Date(month+'-01T00:00:00Z');
  first.setUTCMonth(first.getUTCMonth()+step);
  return first.toISOString().slice(0,7);
}

function CalendarBody({admin}) {
  const [query,setQuery]=useState({view:'month',page:1});
  const [result,setResult]=useState(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    let ignore=false;
    setError(''); setResult(null);
    apiGet('/api/v1/document-calendar?'+new URLSearchParams(query))
      .then(({data})=>{if (!ignore) setResult(data);})
      .catch(err=>{if (!ignore) setError(err.message);});
    return ()=>{ignore=true;};
  },[query]);
  const {month,today,days={},records=[],total,page,pageSize,day,view} = result || {};
  const first=month && new Date(month+'-01T00:00:00Z');
  const length=month ? new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate() : 0;
  const cells=Array.from({length},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
  const choose=(nextMonth,day)=>setQuery({month:nextMonth,view:'month',...(day?{day}:{}),page:1});
  return <>
    <div className="expiry-controls">
      <label className="profile-field"><span>Show approved records</span>
        <select value={query.view} onChange={e=>setQuery({view:e.target.value,page:1,...(month?{month}:{})})}>
          {Object.entries(options).map(([key,title])=><option value={key} key={key}>{title}</option>)}
        </select>
      </label>
      <button type="button" className="text-button" onClick={()=>setQuery({view:'month',page:1})}>Today</button>
    </div>
    {notice && <p role="status">{notice} <button type="button" className="text-button" onClick={()=>setNotice('')}>Dismiss</button></p>}
    {error ? <p role="alert">{error} <button type="button" onClick={()=>setQuery({...query})}>Retry</button></p> :
    !result ? <p role="status">Loading expiry dates…</p> :
    <div className="expiry-content" data-month={view==='month'}>
      {view==='month' && <div className="expiry-month">
        <div className="expiry-controls">
          <button aria-label="Previous month" disabled={month==='1000-01'} type="button" onClick={()=>choose(shift(month,-1))}>←</button>
          <strong>{format(month+'-01',{month:'long',year:'numeric'})}</strong>
          <button aria-label="Next month" disabled={month==='9999-12'} type="button" onClick={()=>choose(shift(month,1))}>→</button>
        </div>
        <div className="expiry-days">
          {['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=><span key={d}>{d}</span>)}
          {cells.map((date,i)=><button type="button" key={date}
            style={i===0?{gridColumnStart:(first.getUTCDay()+6)%7+1}:undefined}
            className={date===today?'is-today':''} disabled={!days[date]}
            aria-label={fullDate(date)+' · '+(days[date]||0)+' due'}
            aria-pressed={date===day} onClick={()=>choose(month,date===day?null:date)}>
            {i+1}{days[date]>0 && <small>{days[date]}</small>}
          </button>)}
        </div>
        <p>Counts show the latest approved version of each document type. Dates use India time.</p>
      </div>}
      <div className="expiry-list">
        <strong role="status">{day ? fullDate(day) : view==='month' ? 'Month total' : options[view]} · {total} {total===1?'record':'records'}</strong>
        {day && <button className="text-button" type="button" onClick={()=>choose(month)}>Show full month</button>}
        {view==='renewal' && <p>A renewal application does not change the expiry date. Only an administrator can pause reminders after checking the proof.</p>}
        {records.map(item=><article key={item.id}>
          <div><b>{item.name}</b><p>{admin && item.clientName+' · '}{item.documentType} · Version {item.version}</p></div>
          <div>
            <span data-overdue={item.remaining!==null && item.remaining<0}>{item.due ? (item.remaining<0?'Expired ':item.remaining===0?'Due today · ':'Due ')+fullDate(item.due) : 'Date not supplied'}</span>
            {item.renewalStatus==='pending' && <p>Renewal proof awaiting review</p>}
            {item.renewalStatus==='verified' && <p>Application verified · Reminders {item.remindersPaused?'paused':'active'}</p>}
            {item.renewalStatus==='rejected' && <p>Proof returned · {item.renewalNote}</p>}
            {!item.renewalId && item.renewalApplied && <p>Renewal reported · Proof missing</p>}
          </div>
          <a href={'/api/v1/document-files/'+item.id} download>Download</a>
          <RenewalProof item={item} admin={admin} onSaved={message=>{
            setNotice(message);
            setQuery({...query,page:records.length===1 && page>1?page-1:page});
          }}/>
        </article>)}
        {!records.length && <p>No approved records match this view.</p>}
        {(page>1 || page*pageSize<total) && <div className="expiry-controls">
          <button type="button" disabled={page<=1} onClick={()=>setQuery({...query,page:page-1})}>Previous</button>
          <span>Page {page}</span>
          <button type="button" disabled={page*pageSize>=total} onClick={()=>setQuery({...query,page:page+1})}>Next</button>
        </div>}
      </div>
    </div>}
  </>;
}

export default function DocumentCalendar({admin=false,revision}) {
  const [open,setOpen]=useState(false);
  const [range,setRange]=useState(false);
  return <details className="expiry-panel" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Expiry calendar and renewals</summary>
    {open && admin && <div className="expiry-controls" role="group" aria-label="Calendar view">
      <button type="button" className="button button-outline" aria-pressed={!range} onClick={()=>setRange(false)}>Approved dates</button>
      <button type="button" className="button button-outline" aria-pressed={range} onClick={()=>setRange(true)}>Compare date range</button>
    </div>}
    {open && (admin && range ? <DocumentRenewalCalendar revision={revision}/> : <CalendarBody key={revision} admin={admin}/>)}
  </details>;
}
