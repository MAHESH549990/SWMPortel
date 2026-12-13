import { useEffect, useRef, useState } from 'react';
import { apiMutate } from './api.js';
import './bags.css';

export const toGrams = value => Math.round(Number(value) * 1000);

export function PackingFields({ rules, value, change, weight, busy }) {
  if (!rules.length) return null;
  const rule = rules.find(row => Number(row.id) === value?.typeId);
  const weights = rule ? value.weights : [];
  const min = rule ? Math.ceil(toGrams(weight) / toGrams(rule.capacity_kg)) : 0;
  const sum = weights.reduce((s, w) => s + toGrams(w), 0);
  const remaining = rule?.supply_mode === 'issued' ? rule.issued - rule.used - rule.damaged : null;
  return <fieldset className="bag-fields waste-span" disabled={busy}>
    <legend>Pack this measurement</legend>
    <label className="profile-field">Colour and maximum net weight
      <select required value={rule?.id || ''} onChange={e => change({typeId: Number(e.target.value), weights: [''], reference: crypto.randomUUID()})}>
        <option value="">Choose a bag type</option>
        {rules.map(t => <option key={t.id} value={t.id}>{t.colour} · {Number(t.capacity_kg)} kg · {t.supply_mode === 'issued' ? 'Issued' : 'Self-supplied'}</option>)}
      </select>
    </label>
    {rule && <>
      <p>{min} bags minimum at this weight{remaining != null && ' · ' + remaining + ' empty bags in stock'}. Weigh each bag without its packaging.</p>
      <div className="bag-weights">{weights.map((w,i) => <label key={i} className="profile-field">Bag {i + 1} (kg)
        <input type="number" required min="0.001" step="0.001" max={rule.capacity_kg} value={w}
          onChange={e => change({...value, weights: weights.map((item,j) => i === j ? e.target.value : item)})}/>
      </label>)}</div>
      <div className="bag-actions">
        <button type="button" className="button button-outline" disabled={weights.length >= 100} onClick={() => change({...value, weights: [...weights,'']})}>Add bag</button>
        {weights.length > 1 && <button type="button" className="text-button" onClick={() => change({...value, weights: weights.slice(0,-1)})}>Remove last</button>}
        <strong aria-live="polite">{sum / 1000} of {Number(weight)} kg packed</strong>
      </div>
      {remaining != null && weights.length > remaining && <p role="alert">Request more empty bags from your administrator.</p>}
      {min > 0 && weights.length > min && <p>Above the minimum bag count. Use the notes to explain bulky material or other reasons.</p>}
    </>}
  </fieldset>;
}

export function SelectBags({ log, disabled, selected, onSelect }) {
  const available = log.bags.filter(b => b.pickup_id == null);
  const total = available.reduce((sum,b) => sum + (selected.includes(b.id) ? toGrams(b.net_kg) : 0), 0);
  return <fieldset className="bag-fields" disabled={disabled}>
    <legend>{log.categoryName} · Record #{log.id}</legend>
    <div className="bag-options">{available.map(b => <label key={b.id}>
      <input type="checkbox" checked={selected.includes(b.id)} onChange={e => onSelect(e.target.checked ? [...selected,b.id] : selected.filter(id => id !== b.id))}/>
      …{b.suffix} · {Number(b.net_kg)} kg
    </label>)}</div>
    <div className="bag-actions"><button type="button" className="text-button" onClick={() => onSelect(selected.length === available.length ? [] : available.map(b => b.id))}>{selected.length === available.length ? 'Clear selection' : 'Select all bags'}</button>
      <strong>{total/1000} kg selected</strong></div>
  </fieldset>;
}

export function BagIssue({ pickupId, count }) {
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [counted,setCounted] = useState('');
  const [reason,setReason] = useState('');
  if (!count) return null;
  async function report() {
    setBusy(true);
    try {
      const reply = await apiMutate('/api/v1/driver/pickups/' + pickupId + '/bag-issue','POST',{counted:Number(counted),reason});
      setNotice(reply.message);
      setReason('');
    } catch (e) { setNotice(e.message); }
    finally { setBusy(false); }
  }
  return <details className="bag-panel"><summary>Report missing bags or a label issue</summary>
    <div className="bag-editor">
      <label className="profile-field">Physical bag count ({count} expected)
        <input type="text" inputMode="numeric" maxLength={6} value={counted} onChange={e => setCounted(e.target.value)}/>
      </label>
      <label className="profile-field">What needs checking?
        <textarea rows="2" maxLength={300} value={reason} onChange={e => setReason(e.target.value)}/>
      </label>
      <button className="button button-outline" type="button" disabled={busy || !/^[0-9]+$/.test(counted) || reason.trim().length<3} onClick={report}>Notify admin</button>
      {notice && <p role="status">{notice}</p>}
    </div>
  </details>;
}

export function BagScanner({ count, codes, onChange, disabled }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const video = useRef(null);
  const append = raw => {
    const code = raw.trim().toUpperCase();
    if (!/^[0-9A-F]{24}$/.test(code)) return setError('Use the 24 characters printed below the QR code.');
    if (codes.includes(code)) return setError('This label is already in the list.');
    if (codes.length >= count) return;
    onChange([...codes, code]);
    setTyped('');
    setError('');
    setScanning(false);
  };
  useEffect(() => {
    if (!scanning || disabled) return;
    let stream, timer, stopped = false;
    const stop = () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach(track => track.stop()); };
    const pause = () => { if (document.hidden) { stop(); setScanning(false); } };
    document.addEventListener('visibilitychange', pause);
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({video:{ facingMode:{ideal:'environment'} },audio:false});
        if (stopped) return stop();
        const el = video.current;
        el.srcObject = stream;
        await el.play();
        const {default: decode} = await import('jsqr');
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', {willReadFrequently:true});
        const tick = () => {
          if (stopped) return;
          if (el.videoWidth && el.videoHeight) {
            canvas.width = Math.min(800, el.videoWidth);
            canvas.height = Math.round(el.videoHeight * canvas.width / el.videoWidth);
            ctx.drawImage(el,0,0,canvas.width,canvas.height);
            const match = decode(ctx.getImageData(0,0,canvas.width,canvas.height).data, canvas.width,canvas.height);
            if (match) { stop(); setScanning(false); append(match.data); return; }
          }
          timer = setTimeout(tick, 200);
        };
        tick();
      } catch {
        if (!stopped) { setError('Camera unavailable. Enter the label code manually.'); setScanning(false); }
        stop();
      }
    })();
    return () => { stop(); document.removeEventListener('visibilitychange',pause); };
  }, [scanning, disabled]);
  if (!count) return null;
  return <fieldset className="bag-fields" disabled={disabled}>
    <legend>Check bag labels · {codes.length}/{count}</legend>
    {scanning && <video muted playsInline ref={video} aria-label="QR camera preview"/>}
    {codes.length < count && <>
      <button className="button button-outline" type="button" onClick={() => { setError(''); setScanning(!scanning); }}>{scanning ? 'Stop camera' : 'Scan QR code'}</button>
      {!scanning && <div className="bag-actions">
        <label className="profile-field">Printed code<input value={typed} autoComplete="off" maxLength={24} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); append(typed); } }}/></label>
        <button className="text-button" type="button" onClick={() => append(typed)}>Add code</button>
      </div>}
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="bag-actions">{codes.map(code => <button type="button" key={code} disabled={scanning} onClick={() => onChange(codes.filter(c => c !== code))} className="text-button" aria-label={'Remove ' + code.slice(-6)}>…{code.slice(-6)} ×</button>)}</div>
  </fieldset>;
}

export function ReceiveBags({ item, disabled, receive }) {
  const [codes,setCodes] = useState([]);
  const count = Number(item.bagCount);
  return <div className="bag-receipt">
    <BagScanner count={count} codes={codes} onChange={setCodes} disabled={disabled}/>
    <button className="button button-outline" disabled={disabled || codes.length !== count} onClick={() => receive(item.id,codes)}>Receive into MRF</button>
  </div>;
}
