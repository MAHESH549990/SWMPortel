import { useEffect, useId, useRef, useState } from 'react';
import { apiGet } from './api.js';

const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});

export function PickupPhoto({ id, submitted }) {
  const url = '/api/v1/pickup-evidence/' + id + '/photo';
  return <span className="collection-files">
    <a className="pickup-photo-link" href={url} target="_blank" rel="noreferrer">Original photo</a>
    {submitted && <a className="pickup-photo-link" href={url + '?copy=stamped'} target="_blank" rel="noreferrer">GPS copy</a>}
  </span>;
}

export function PickupTimeline({ id }) {
  const dialog = useRef(null);
  const heading = useId();
  const [events, setEvents] = useState(null);
  const [versions,setVersions] = useState([]);
  const [error, setError] = useState('');
  const sequence = useRef(0);
  async function open() {
    if (!dialog.current.open) dialog.current.showModal();
    const request = ++sequence.current;
    setEvents(null);
    setVersions([]);
    setError('');
    try {
      const { data } = await apiGet('/api/v1/pickup-evidence/' + id + '/timeline');
      if (request === sequence.current) { setEvents(data.events); setVersions(data.corrections || []); }
    } catch (caught) {
      if (request === sequence.current) setError(caught.message);
    }
  }
  return <>
    <button type="button" className="text-button collection-history-link" onClick={open}>View timeline</button>
    <dialog ref={dialog} className="collection-history" aria-labelledby={heading}>
      <header>
        <div><span className="eyebrow">COLLECTION HISTORY · IST</span><h2 id={heading}>Pickup #{id}</h2></div>
        <button type="button" className="button button-outline" onClick={() => dialog.current.close()}>Close</button>
      </header>
      {error ? <p role="alert">{error} <button type="button" className="text-button" onClick={open}>Retry</button></p>
        : !events ? <p role="status">Loading history…</p>
        : !events.length ? <p>No events were recorded for this pickup.</p>
        : <ol>{events.map((event, index) => <li key={index}>
          <strong>{event.label}{event.weightKg != null && ' · ' + event.weightKg + ' kg'}</strong>
          <time dateTime={event.at}>{dateTime.format(new Date(event.at))}</time>
        </li>)}</ol>}
      {versions.length > 0 && <section><h3>Earlier submissions</h3>
        {versions.map(v => <article key={v.id} className="bag-panel">
          <strong>{dateTime.format(new Date(v.at))} · {v.actualKg} kg · GPS {v.gpsCheck}</strong>
          <span>{v.allocations.map(a => 'Log #' + a.logId + ' · ' + a.kg + ' kg').join(' / ')}</span>
          <p>{v.reason}</p>
          <div className="bag-actions">
            <a className="pickup-photo-link" target="_blank" rel="noreferrer" href={'/api/v1/pickup-evidence/' + id + '/photo?revision=' + v.id}>Previous photo</a>
            <a className="pickup-photo-link" target="_blank" rel="noreferrer" href={'/api/v1/pickup-evidence/' + id + '/photo?revision=' + v.id + '&copy=stamped'}>Previous GPS copy</a>
          </div>
        </article>)}
      </section>}
    </dialog>
  </>;
}

export function usePickupStatus(records) {
  const [status, setStatus] = useState('');
  const filter = <label className="collection-status-filter">Pickup status
    <select value={status} onChange={event => setStatus(event.target.value)}>
      <option value="">All statuses</option>
      {['requested', 'assigned', 'driver_picked', 'exception', 'supervisor_reviewed', 'completed', 'cancelled'].map(key =>
        <option key={key} value={key}>{key.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase())}</option>)}
    </select>
    {status && <button type="button" className="text-button" onClick={() => setStatus('')}>Clear filter</button>}
  </label>;
  const results = status ? records.filter(pickup => pickup.status === status) : records;
  return [results, <div className="collection-status-row">{filter}
    {status && <span role="status">{results.length} of {records.length} loaded requests</span>}
  </div>, Boolean(status)];
}

export function SupervisorLocations({ MapComponent }) {
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    let loading = false;
    async function load() {
      if (!alive || loading || document.hidden) return;
      loading = true;
      try {
        const { data } = await apiGet('/api/v1/staff/pickup-tracking');
        if (alive) { setSessions(data.sessions); setError(''); }
      } catch (err) {
        if (alive) { setSessions([]); setError(err.message); }
      } finally { loading = false; }
    }
    load();
    const timer = setInterval(load, 15000);
    document.addEventListener('visibilitychange', load);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, []);
  if (error) return <p role="alert">{error}</p>;
  return sessions.length ? <MapComponent sessions={sessions}/> : null;
}
