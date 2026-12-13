import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { apiGet, apiMutate } from './api.js';
import { downloadXlsx } from './xlsx.js';

const time = new Intl.DateTimeFormat('en-IN', { dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Kolkata' });
const format = date => time.format(new Date(date));
const ruleName = rule => rule.client + ' · ' + rule.category + ' · ' + rule.colour + ' · ' + Number(rule.capacity_kg) + ' kg';

function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} aria-label={title} className="collection-history bag-dialog" onClose={onClose}>
    <header><h2>{title}</h2><button className="button button-outline" onClick={() => ref.current.close()}>Close</button></header>
    {children}
  </dialog>;
}

function Labels({ rows, rules, date, close }) {
  const [labels, setLabels] = useState([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    import('qrcode').then(({default:qr}) => Promise.all(rows.map(async b => ({
      ...b, url: await qr.toDataURL(b.label_code, {width:240, margin:4,errorCorrectionLevel:'Q'}),
    })))).then(result => { if (current) setLabels(result); }).catch(() => setError(true));
    return () => { current = false; };
  }, [rows]);
  const sheet = <div className="bag-label-sheet">{labels.map(b => {
    const rule = rules.get(b.type_id);
    return <article key={b.id}>
      <img src={b.url} alt={'QR for bag ' + b.id}/>
      <div><strong>SWM · {rule.colour} · {Number(b.net_kg)} kg</strong>
        <span>{rule.category}</span><span>{date} · Log #{b.log_id}</span></div>
      <code>{b.label_code}</code>
    </article>;
  })}</div>;
  return <Dialog title="Bag labels" onClose={close}>
    {error ? <p role="alert">Labels could not be generated. Close and try again.</p> : !labels.length ? <p>Generating labels…</p> :
      <><p>Attach each label once. Reprinting preserves the original ID.</p>
        <button className="button button-green" onClick={() => window.print()}>Print {labels.length} labels</button>
        {sheet}{createPortal(<div className="bag-print-only" aria-hidden="true">{sheet}</div>, document.body)}</>}
  </Dialog>;
}

function StockEditor({ rule, admin, clients, categories, save, close }) {
  const [action, setAction] = useState(!rule ? 'create' : !rule.active ? 'enabled' : rule.supply_mode === 'self' ? 'disabled' : admin ? 'issued' : 'damaged');
  const [mode, setMode] = useState('issued');
  const [reference] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const payload = rule ? { typeId: Number(rule.id), action, quantity: Number(data.quantity || 0), reason: data.reason, reference } : {
      clientId: Number(data.client), categoryId: Number(data.category), colour: data.colour,
      capacityKg: Number(data.capacity), supplyMode: mode, reorderAt: Number(data.reorder || 0),
    };
    setBusy(true);
    try {
      await apiMutate('/api/v1/bags/' + (rule ? 'stock' : 'types'), 'POST', payload);
      save();
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return <Dialog title={rule ? 'Record a change' : 'Set a bag rule'} onClose={close}>
    <form className="bag-editor" onSubmit={submit}>
      {rule ? <>
        <strong>{ruleName(rule)}</strong>
        <label className="profile-field">Change<select value={action} onChange={e => setAction(e.target.value)}>
          {rule.active && rule.supply_mode === 'issued' && <>
            {admin && <option value="issued">Issue new empty bags</option>}
            <option value="damaged">Record damaged empty bags</option>
          </>}
          {admin && <option value={rule.active ? 'disabled':'enabled'}>{rule.active ? 'Disable rule' : 'Enable rule'}</option>}
        </select></label>
        {['issued','damaged'].includes(action) && <label className="profile-field">Bag count<input required type="number" min="1" max="1000000" name="quantity"/></label>}
        {action === 'disabled' && <p>With no other active rule, new measurements for this category will no longer require bags. Existing labels remain valid.</p>}
        <label className="profile-field">Reason or delivery reference<input required minLength={2} maxLength={300} name="reason"/></label>
      </> : <>
        <p>Each new entry for this client and category will require individual bag weights. Confirm the colour and net capacity with the client.</p>
        <label className="profile-field">Client<select required name="client" defaultValue=""><option value="">Select a client</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name} · #{c.id}</option>)}</select></label>
        <label className="profile-field">Waste category<select required name="category" defaultValue=""><option value="">Select a category</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="profile-field">Bag colour<input required name="colour" maxLength={48}/></label>
        <label className="profile-field">Maximum net weight (kg)<input required name="capacity" type="number" min="0.001" max="9999999.999" step="0.001"/></label>
        <label className="profile-field">Empty bag supply<select value={mode} onChange={e => setMode(e.target.value)}>
          <option value="issued">Issued from our stock</option><option value="self">Purchased by client</option>
        </select></label>
        {mode === 'issued' && <label className="profile-field">Low stock at or below<input required type="number" name="reorder" min="0" max="1000000" defaultValue="0"/></label>}
      </>}
      {error && <p role="alert">{error}</p>}
      <button className="button button-green" disabled={busy}>{busy ? 'Saving…' : rule ? 'Confirm change' : 'Activate rule'}</button>
    </form>
  </Dialog>;
}

function Stamps({ bag, close }) {
  const [history, setHistory] = useState();
  const [error, setError] = useState('');
  useEffect(() => {
    apiGet('/api/v1/bags/' + bag.id + '/stamps').then(r => setHistory(r.data.stamps)).catch(e => setError(e.message));
  },[bag.id]);
  return <Dialog title={'Bag …' + bag.label_code.slice(-6)} onClose={close}>
    {error ? <p role="alert">{error}</p> : !history ? <p role="status">Loading stamps…</p> :
      <ol>{history.map((s,i) => <li key={i}><strong>{s.stage.replaceAll('_',' ')} {s.pickup_id && ' · #' + s.pickup_id}</strong>
        <span>{s.name || s.role} · {format(s.created_at)} IST</span></li>)}</ol>}
  </Dialog>;
}

export default function BagRegister({ admin = false }) {
  const [date,setDate] = useState(() => new Date(Date.now()+19800000).toISOString().slice(0,10));
  const [owner,setOwner] = useState('');
  const [page,setPage] = useState(1);
  const [refresh,setRefresh] = useState(0);
  const [data,setData] = useState();
  const [error,setError] = useState('');
  const [modal,setModal] = useState();
  const [notice,setNotice] = useState('');
  const close = () => setModal(null);
  useEffect(() => {
    let current = true;
    setData(null); setError('');
    if (!date) return;
    apiGet('/api/v1/bags?date=' + date + '&page=' + page + (owner ? '&clientId=' + owner : ''))
      .then(r => { if (current) setData(r.data); }).catch(e => { if (current) setError(e.message); });
    return () => { current=false; };
  },[date,owner,page,refresh]);
  const rules = new Map(data?.rules.map(t => [t.id,t]));
  const packed = new Map(data?.summary.map(r => [r.type_id,r]));
  const collected = new Map(data?.collected.map(r => [r.type_id,Number(r.collected)]));
  const total = key => data?.summary.reduce((s,r) => s + Number(r[key]),0);
  const current = data?.rules.filter(t => packed.has(t.id) || collected.has(t.id));
  const save = () => { close(); setNotice('Saved. The register has been updated.'); setOwner(''); setPage(1); setRefresh(v=>v+1); };
  const download = () => downloadXlsx('bags-' + date + '.xlsx', [
    ['Date (IST)','Client','Client ID','Category','Colour','Capacity kg','Packed','Net kg','Collected','Awaiting request'],
    ...current.map(t => [date,t.client,t.client_user_id,t.category,t.colour,Number(t.capacity_kg),Number(packed.get(t.id)?.packed || 0),
      Number(packed.get(t.id)?.kg || 0),collected.get(t.id)||0,Number(packed.get(t.id)?.unassigned || 0)]),
  ]);
  return <section className="waste-page bag-register">
    <div className="page-title-row"><div><div className="eyebrow">FORM 3 / PACKAGING</div><h1>Bag register<span className="title-period">.</span></h1>
      <p>Match daily weights to labelled bags and follow each handover.</p></div>
      {admin ? <button className="button button-green" disabled={!data} onClick={() => setModal({edit:true})}>Set bag rule</button> :
        <Link className="button button-green" to="/client/daily-waste-logs">Record waste</Link>}</div>
    <div className="bag-actions bag-filters">
      <label className="profile-field">Register date (IST)<input type="date" value={date} onChange={e => { setDate(e.target.value); setPage(1); }}/></label>
      {admin && data && <label className="profile-field">Client<select value={owner} onChange={e => { setOwner(e.target.value);setPage(1); }}>
        <option value="">All clients</option>{data.clients.map(c => <option value={c.id} key={c.id}>{c.name} · #{c.id}</option>)}</select></label>}
      <button className="button button-outline" onClick={() => setRefresh(n=>n+1)}>Refresh</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error ? <p role="alert">{error}</p> : !date ? <p>Choose a date to view the register.</p> : !data ? <p role="status">Loading register…</p> : <>
      <div className="bag-stats">{[['Packed', total('packed')],['Net waste (kg)', Number(total('kg').toFixed(3))],['Collected', [...collected.values()].reduce((a,b)=>a+b,0)],['Awaiting request', total('unassigned')]].map(([k,v]) => <div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
      <section className="bag-panel">
        <div className="bag-actions"><h2>Daily movement</h2>
          <button className="button button-outline" disabled={!current.length} onClick={download}>Download Excel</button></div>
        <p>Packing follows the measurement date. Collection follows the driver’s recorded handover date. Awaiting request shows the current balance for that measurement date.</p>
        {current.map(t => <div className="bag-row" key={t.id}><strong>{ruleName(t)}</strong>
          <span>{packed.get(t.id)?.packed || 0} packed · {Number(packed.get(t.id)?.kg || 0)} kg · {collected.get(t.id)||0} collected</span></div>)}
        {!current.length && <p>No movement for this date.</p>}
      </section>
      <section className="bag-panel">
        <div className="bag-actions"><h2>Labels and stamps</h2>
          <button className="button button-outline" disabled={!data.bags.length} onClick={() => setModal({labels:data.bags})}>Print page labels</button></div>
        {!data.bags.length && <p>Labels appear here after packing a daily measurement.</p>}
        {data.bags.map(b => <div className="bag-row" key={b.id}>
          <div><strong>…{b.label_code.slice(-6)} · {Number(b.net_kg)} kg</strong><span>{ruleName(rules.get(b.type_id))}</span></div>
          <span>Log #{b.log_id} · {b.stage.replaceAll('_',' ')} {b.pickup_id && ' · Pickup #' + b.pickup_id}</span>
          <div className="bag-actions"><button className="text-button" onClick={() => setModal({bag:b})}>View stamps</button>
            <button className="text-button" onClick={() => setModal({labels:[b]})}>QR label</button></div>
        </div>)}
        {(page > 1 || total('packed') > 100) && <div className="bag-actions"><button disabled={page===1} className="text-button" onClick={()=>setPage(page-1)}>Previous</button>
          Page {page}<button className="text-button" disabled={total('packed') <= page*100} onClick={()=>setPage(page+1)}>Next</button></div>}
      </section>
      <section className="bag-panel"><h2>Current stock</h2>
        {!data.rules.length && <p>No bag rules configured. Existing measurement and collection steps remain available.</p>}
        {data.rules.map(t => {
          const remaining = t.issued-t.used-t.damaged;
          return <div className="bag-row" key={t.id}>
            <div><strong>{ruleName(t)}</strong><span>{t.supply_mode==='issued' ? t.issued + ' issued · ' + t.used + ' packed · ' + t.damaged + ' damaged' : t.used + ' packed · Self-supplied'}</span></div>
            {!t.active ? <span>Disabled</span> : t.supply_mode === 'issued' && <strong className={remaining<=t.reorder_at?'bag-low':''}>{remaining} left {remaining<=t.reorder_at && '· Reorder'}</strong>}
            {(admin || !!t.active && t.supply_mode === 'issued') && <button className="button button-outline" onClick={() => setModal({edit:true,rule:t})}>{admin ? 'Manage' : 'Report damage'}</button>}
          </div>;
        })}
      </section>
      <section className="bag-panel"><h2>Stock entries</h2><p>Latest 100 changes recorded on {date} (IST).</p>
        {data.events.map(e => <div key={e.id} className="bag-row"><div><strong>{ruleName(rules.get(e.type_id))}</strong><span>{format(e.created_at)} · {e.action} {e.quantity || ''} {e.reason || ''}</span></div>
          {e.minimum_bags && Number(e.minimum_bags)<e.quantity && <strong className="bag-low">Log #{e.log_id} · {e.quantity} used, minimum {e.minimum_bags}. Check volume.</strong>}</div>)}
      </section>
      {modal?.edit && <StockEditor rule={modal.rule} admin={admin} clients={data.clients} categories={data.categories} save={save} close={close}/>}
      {modal?.bag && <Stamps bag={modal.bag} close={close}/>}
      {modal?.labels && <Labels rows={modal.labels} rules={rules} close={close} date={date}/>}
    </>}
  </section>;
}
