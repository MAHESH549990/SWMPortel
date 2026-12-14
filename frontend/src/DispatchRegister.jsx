import { useEffect, useRef, useState } from 'react';
import { apiGet, apiMutate, apiUpload } from './api.js';
import './dispatch-register.css';

const base = '/api/v1/admin/mrf';
const fields = {
  vendor: [
    ['recipientName','Recipient name',190],['pcbNumber','PCB authorization number',190],
    ['address','Recipient address',500],['contact','Recipient contact',80],
    ['validFrom','Valid from','date'],['validUntil','Valid through','date'],
  ],
  dispatch: [
    ['quantityKg','Net dispatch weight (kg)','number'],['vehicle','Vehicle number',32],
    ['invoice','Invoice number',100],['invoiceDate','Invoice date','date'],
    ['slip','Weighbridge slip number',120],['ewayBill','E-way bill number',120],
    ['po','Purchase order',120,true],['so','Sales order',120,true],['remarks','Dispatch notes',1000,true],
  ],
};

function Proof({ id, children }) {
  return id ? <a href={base + '/proofs/' + id} className="pickup-photo-link" download>{children}</a> : <strong>Missing file</strong>;
}

function Review({ vendor, busy, save }) {
  if (!['approved','pending'].includes(vendor.status)) return null;
  const revoking = vendor.status === 'approved';
  return <form className="vendor-review" onSubmit={event => {
    event.preventDefault();
    const decision = event.nativeEvent.submitter?.value;
    if (!decision) return;
    const note = new FormData(event.currentTarget).get('note');
    if (window.confirm('Record ' + decision + ' for ' + vendor.recipientName + ' (' + vendor.pcbNumber + ')?')) {
      save(() => apiMutate(base + '/vendors/' + vendor.id + '/review','PATCH',{decision,note}));
    }
  }}>
    <label className="profile-field"><span>{revoking ? 'Revocation reason' : 'Review note'}</span>
      <input name="note" required minLength="3" maxLength="500" disabled={busy}/>
    </label>
    <div className="dispatch-actions">{revoking ?
      <button value="revoked" className="button button-outline" disabled={busy}>Revoke authorization</button> : <>
        <button value="approved" className="button button-green" disabled={busy}>Approve after review</button>
        <button value="rejected" className="button button-outline" disabled={busy}>Reject</button>
      </>}
    </div>
  </form>;
}

function RecordForm({ kind, data, facilityId, categories, save, busy }) {
  const [selected,setSelected] = useState('');
  const [requestKey] = useState(() => crypto.randomUUID());
  const dispatching = kind === 'dispatch';
  const valid = data.vendors.filter(v => v.state === 'approved');
  const vendor = valid.find(v => String(v.id) === selected);
  if (dispatching && !valid.length) return <p className="dispatch-note">No current approvals. Submit a recipient document or check the review queue.</p>;
  function submit(event) {
    event.preventDefault();
    const {proof,...input} = Object.fromEntries(new FormData(event.currentTarget));
    const form = {...input,originalName:proof.name,facilityId:Number(facilityId)};
    if (dispatching) {
      if (!vendor || !window.confirm('Dispatch ' + input.quantityKg + ' kg of ' + vendor.categoryName + ' to ' + vendor.recipientName + '? This records a stock movement.')) return;
      Object.assign(form,{categoryId:Number(vendor.categoryId),authorizationId:Number(vendor.id),requestKey});
    } else form.categoryId = Number(input.categoryId);
    save(() => apiUpload(base + (dispatching ? '/dispatches' : '/vendors'), proof, form));
  }
  return <form className="dispatch-fields" onSubmit={submit}>
    {dispatching ? <>
      <label className="profile-field dispatch-full"><span>Approved recipient and stream</span>
        <select required value={selected} onChange={e=>setSelected(e.target.value)}>
          <option value="">Choose an approval</option>
          {valid.map(v=><option key={v.id} value={v.id}>{v.recipientName} · {v.categoryName} · {v.pcbNumber}</option>)}
        </select>
      </label>
      {vendor && <div className="dispatch-note dispatch-full"><strong>{vendor.recipientName}</strong><br/>{vendor.address} · {vendor.contact}<br/>Authorization valid through {vendor.validUntil} · <Proof id={vendor.proofFileId}>View proof</Proof></div>}
    </> : <label className="profile-field dispatch-full"><span>Authorized waste category</span>
      <select name="categoryId" required defaultValue=""><option value="">Select waste category</option>
        {categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}
      </select>
    </label>}
    {fields[kind].map(([name,label,limit,optional]) =>
      <label className={'profile-field ' + (name === 'remarks' ? 'dispatch-full':'')} key={name}>
        <span>{label} {optional && <small>Optional</small>}</span>
        <input required={!optional} name={name} type={typeof limit==='number'?'text':limit}
          maxLength={typeof limit==='number'?limit:undefined} min={limit==='number'?'0.001':undefined}
          step={limit==='number'?'0.001':undefined} max={name==='invoiceDate'?data.today:undefined}/>
      </label>)}
    <label className="profile-field dispatch-full"><span>{dispatching ? 'Dispatch evidence' : 'PCB authorization document'}</span>
      <input name="proof" required type="file" accept="application/pdf,image/jpeg,image/png,image/webp"/>
      <small>{dispatching && 'Combine the invoice, slip and transport evidence into one file. '}PDF, JPEG, PNG or WebP · 10 MB maximum</small>
    </label>
    <button className="button button-green dispatch-full" disabled={busy}>{busy ? 'Saving…' : dispatching ? 'Record dispatch' : 'Submit for review'}</button>
  </form>;
}

export default function DispatchRegister({facilityId, categories, supervisor, onSaved}) {
  const [data,setData] = useState(null);
  const [section,setSection] = useState('review');
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const seq = useRef(0);
  const [version,setVersion] = useState(0);
  async function load() {
    if (!facilityId) return;
    const request = ++seq.current;
    setError('');
    try {
      const response = await apiGet(base + '/vendors/' + facilityId);
      if (seq.current === request) setData(response.data);
    } catch (e) { if (seq.current === request) setError(e.message); }
  }
  useEffect(()=>{load();return ()=>{seq.current++;};},[facilityId]);
  async function save(action) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await action();
      setNotice(result.message);
      setData(null);
      setVersion(v=>v+1);
      setSection(section === 'dispatch' ? 'ledger' : 'review');
      await Promise.all([load(),onSaved()]);
    } catch (e) { setError(e.message); }
    finally {setBusy(false);}
  }
  return <section className="statutory-admin-section dispatch-register">
    <span className="eyebrow">RECIPIENTS &amp; TRANSPORT</span>
    <h2>Dispatch stock</h2>
    {!facilityId ? <p className="dispatch-note">Choose an active facility to manage authorizations and outgoing loads.</p> :
      <>
        {error && <div className="dispatch-note" role="alert">{error} <button className="text-button" onClick={load}>Refresh</button></div>}
        {notice && <p role="status" className="dispatch-note">{notice}</p>}
        {!data ? !error && <p role="status">Checking this facility…</p> :
          <>
            <div className="dispatch-actions">
              {Object.entries({review:'Authorizations',vendor:'Add recipient',dispatch:'New dispatch',ledger:'Dispatch history'}).map(([key,title]) =>
                <button type="button" key={key} disabled={busy} className={'button ' + (section === key ? 'button-green':'button-outline')}
                  aria-pressed={section===key} onClick={()=>{setSection(key);setNotice('');setError('');}}>{title}</button>)}
            </div>
            {['vendor','dispatch'].includes(section) && <RecordForm key={section+version} kind={section} data={data}
              facilityId={facilityId} categories={categories} save={save} busy={busy}/>}
            {section==='review' && <div className="dispatch-list">
              <p>Check the authorization file against the recipient, category and validity dates. Approval records an internal review.</p>
              {!data.vendors.length && <p className="dispatch-note">No authorizations registered for this facility.</p>}
              {data.vendors.map(v=><details key={v.id + v.status}>
                <summary><strong>{v.recipientName}</strong> · {v.categoryName} <span>{v.state}</span></summary>
                <p>{v.address} · {v.contact}</p>
                <p>PCB {v.pcbNumber} · {v.validFrom} to {v.validUntil}</p>
                <Proof id={v.proofFileId}>Download authorization</Proof>
                {v.reviewNote && <p>Review · {v.reviewNote}</p>}
                {v.revocationNote && <p>Revocation · {v.revocationNote}</p>}
                {!supervisor && <Review vendor={v} busy={busy} save={save}/>}
              </details>)}
            </div>}
            {section==='ledger' && <div className="dispatch-list">
              <p>Latest 100 loads at this facility. Processed lots can combine sources.</p>
              {!data.dispatches.length && <p className="dispatch-note">No dispatches yet.</p>}
              {data.dispatches.map(d=><details key={d.id}>
                <summary>#{d.id} · <strong>{d.recipientName}</strong> · {d.kg} kg <span>{d.correctionId ? 'Reversed' : d.receipt ? 'Received' : 'In transit'}</span></summary>
                <p>{d.categoryName} · Invoice {d.invoice || 'Unavailable'} · Vehicle {d.vehicle || 'Unavailable'}</p>
                {d.proofFileId ? <>
                  <p>PCB {d.pcbNumber} · Slip {d.slip} · E-way bill {d.ewayBill}</p>
                  <div className="dispatch-actions"><Proof id={d.vendorFileId}>Authorization #{d.authorizationId}</Proof><Proof id={d.proofFileId}>Dispatch file</Proof></div>
                </> : <p className="dispatch-note">Legacy load without linked authorization evidence.</p>}
                {d.lots.map(l=><p key={l.lotId}>Lot #{l.lotId} · {l.clientId ? 'Client #' + l.clientId : 'Unattributed or outside scope'} · {l.kg} kg</p>)}
              </details>)}
            </div>}
          </>}
      </>}
  </section>;
}
