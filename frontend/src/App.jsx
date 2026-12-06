import { useEffect, useMemo, useRef, useState, createContext, useContext } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiGet, apiMutate, replaceCsrfToken } from './api.js';

const AuthContext = createContext(null);
const useAuth = () => useContext(AuthContext);

function Icon({ name, size = 18 }) {
  const paths = {
    leaf: <><path d="M20 4c-8 0-13 3-13 9a6 6 0 0 0 6 6c6 0 9-5 7-15Z"/><path d="M4 21c3-6 7-9 13-13"/></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    people: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h8"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.1.9-1.2 2.1-1.4-.5a8 8 0 0 1-1.4.8l-.3 1.5h-2.5l-.3-1.5a8 8 0 0 1-1.4-.8l-1.4.5-1.2-2.1 1.1-.9a8 8 0 0 1 0-1.6l-1.1-.9 1.2-2.1 1.4.5a8 8 0 0 1 1.4-.8l.3-1.5h2.5l.3 1.5a8 8 0 0 1 1.4.8l1.4-.5 1.2 2.1-1.1.9a8 8 0 0 1 0 1.6Z"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    back: <><path d="M19 12H5M11 18l-6-6 6-6"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.file}</svg>;
}

function Flash({ flash, onDismiss }) {
  if (!flash) return null;
  return <div className={`flash flash-${flash.type || 'success'}`} role={flash.type === 'error' ? 'alert' : 'status'}>
    <span className="flash-mark"><Icon name={flash.type === 'error' ? 'file' : 'check'} size={15}/></span>
    <span>{flash.text}</span>
    {onDismiss && <button className="flash-close" onClick={onDismiss} aria-label="Dismiss message">×</button>}
  </div>;
}

function Brand({ inverse = false }) {
  return <Link to="/" className={`brand ${inverse ? 'brand-inverse' : ''}`} aria-label="SWM Portal home">
    <span className="brand-mark"><Icon name="leaf" size={21}/></span>
    <span className="brand-name">SWM<span>PORTAL</span></span>
  </Link>;
}

function AuthFrame({ children, mode }) {
  return <main className="auth-page">
    <section className="auth-story">
      <div className="auth-story-top"><Brand inverse/><span className="workspace-label"><i/> ORGANIZATION WORKSPACE</span></div>
      <div className="story-copy">
        <div className="story-kicker">SOLID WASTE · COMPLIANCE · OPERATIONS</div>
        <h1>Make every<br/><em>material</em> matter.</h1>
        <p>One clear chain of custody from the factory floor to its next useful life.</p>
        <div className="story-lines" aria-label="Portal capabilities">
          <div><b>01</b><span>Accountable flows</span><small>Every handoff has a record.</small></div>
          <div><b>02</b><span>Evidence in context</span><small>Documents follow the material.</small></div>
          <div><b>03</b><span>Access with purpose</span><small>Teams see only their work.</small></div>
        </div>
      </div>
      <div className="story-foot"><span>INDIA · FIELD OPERATIONS</span><span>EST. 2026</span></div>
      <div className="story-art" aria-hidden="true"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit orbit-three"/><div className="art-seed">↗</div><span className="art-caption">TRACE<br/>IT FORWARD</span></div>
    </section>
    <section className="auth-panel">
      <header className="auth-mobile-brand"><Brand/></header>
      <div className="auth-card-wrap">
        <div className="auth-overline">{mode === 'login' ? 'YOUR WORKSPACE AWAITS' : 'JOIN YOUR ORGANIZATION'}</div>
        <h2>{mode === 'login' ? 'Welcome back.' : 'Request access.'}</h2>
        <p className="auth-subtitle">{mode === 'login' ? 'Sign in with your organization account.' : 'Create a client account for administrator review.'}</p>
        {children}
        <div className="auth-security"><Icon name="lock" size={15}/><span>Protected sign-in · Your records stay within your organization.</span></div>
      </div>
      <footer className="auth-footer"><span>© SWM Portal 2026</span><span>AUTHORIZED ORGANIZATION USE</span></footer>
    </section>
  </main>;
}

function PasswordField({ label, value, onChange, autoComplete, required = true }) {
  const [show, setShow] = useState(false);
  return <label className="field">
    <span>{label}</span>
    <span className="input-wrap"><input type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete} required maxLength={128}/>
      <button type="button" className="reveal-button" onClick={() => setShow((current) => !current)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'HIDE' : 'SHOW'}</button>
    </span>
  </label>;
}

function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(location.state?.flash || null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={user.role === 'admin' ? '/admin/clients' : '/dashboard'} replace/>;
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const signedIn = await login(email, password);
      navigate(signedIn.role === 'admin' ? '/admin/clients' : '/dashboard', { replace: true, state: { flash: { type: 'success', text: `Welcome back, ${signedIn.name}.` } } });
    } catch (caught) { setError(caught.message || 'Sign in could not be completed.'); }
    finally { setBusy(false); }
  }
  return <AuthFrame mode="login">
    <Flash flash={error ? { type: 'error', text: error } : notice} onDismiss={() => { setError(''); setNotice(null); }}/>
    <form className="auth-form" onSubmit={submit}>
      <label className="field"><span>Work email</span><span className="input-wrap"><span className="field-icon">@</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" placeholder="name@organization.com" required maxLength={190}/></span></label>
      <PasswordField label="Password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password"/>
      <div className="form-meta"><span>Use your approved organization account.</span><Link to="/signup">Need access?</Link></div>
      <button className="button button-dark button-wide" disabled={busy}>{busy ? <><span className="spinner"/> Signing in</> : <>Sign in <Icon name="arrow" size={17}/></>}</button>
    </form>
    <div className="auth-form-bottom"><span>New to this workspace?</span><Link to="/signup">Request a client account <Icon name="arrow" size={14}/></Link></div>
  </AuthFrame>;
}

function SignupPage() {
  const { user, signup } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/dashboard" replace/>;
  async function submit(event) {
    event.preventDefault(); setError('');
    if (password !== confirmation) return setError('The passwords do not match.');
    if (new TextEncoder().encode(password).length > 72) return setError('Choose a password up to 72 bytes long.');
    setBusy(true);
    try {
      await signup({ name, email, password });
      navigate('/login', { replace: true, state: { flash: { type: 'success', text: 'Your request was sent. An administrator must approve it before you can sign in.' } } });
    } catch (caught) { setError(caught.message || 'Your request could not be submitted.'); }
    finally { setBusy(false); }
  }
  return <AuthFrame mode="signup">
    <Flash flash={error ? { type: 'error', text: error } : null}/>
    <form className="auth-form" onSubmit={submit}>
      <label className="field"><span>Full name</span><span className="input-wrap"><input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" placeholder="Your name" required maxLength={120}/></span></label>
      <label className="field"><span>Work email</span><span className="input-wrap"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="name@organization.com" required maxLength={190}/></span></label>
      <PasswordField label="Create password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password"/>
      <div className="password-hint"><span className={password.length >= 12 ? 'hint-ok' : ''}/><span>At least 12 characters · up to 72 bytes</span></div>
      <PasswordField label="Confirm password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password"/>
      <button className="button button-dark button-wide" disabled={busy}>{busy ? <><span className="spinner"/> Sending request</> : <>Request access <Icon name="arrow" size={17}/></>}</button>
      <p className="approval-note"><span className="approval-dot"/> New client accounts need administrator approval before sign-in.</p>
    </form>
    <div className="auth-form-bottom"><span>Already approved?</span><Link to="/login">Return to sign in <Icon name="arrow" size={14}/></Link></div>
  </AuthFrame>;
}

function Avatar({ name }) {
  const initials = (name || 'U').trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  return <span className="avatar" aria-hidden="true">{initials}</span>;
}

function PortalLayout({ children }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [flash, setFlash] = useState(location.state?.flash || null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [query, setQuery] = useState('');
  const paletteRef = useRef(null);
  const queryRef = useRef(null);
  const guideRef = useRef(null);
  useEffect(() => {
    if (location.state?.flash) {
      setFlash(location.state.flash);
      navigate(location.pathname + location.search, { replace: true, state: null });
    }
  }, [location.state, location.pathname, location.search, navigate]);
  const admin = user?.role === 'admin';
  const quickLinks = admin
    ? [{ to: '/admin/clients', label: 'Client accounts', detail: 'Review requests and account access' }]
    : [{ to: '/dashboard', label: 'Workspace overview', detail: 'View your account workspace' }];
  useEffect(() => {
    const onShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.repeat) {
        event.preventDefault(); setQuery(''); setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);
  useEffect(() => {
    if (paletteOpen && paletteRef.current && !paletteRef.current.open) paletteRef.current.showModal();
    if (paletteOpen) queryRef.current?.focus();
    if (!paletteOpen && paletteRef.current?.open) paletteRef.current.close();
  }, [paletteOpen]);
  useEffect(() => {
    if (guideOpen && guideRef.current && !guideRef.current.open) guideRef.current.showModal();
    if (!guideOpen && guideRef.current?.open) guideRef.current.close();
  }, [guideOpen]);
  async function signOut() {
    try { await logout(); navigate('/login', { replace: true, state: { flash: { type: 'success', text: 'You have been securely signed out.' } } }); }
    catch { setFlash({ type: 'error', text: 'Sign out could not be completed. Please retry.' }); }
  }
  const navItems = admin
    ? [{ to: '/admin/clients', label: 'Client accounts', icon: 'people' }]
    : [{ to: '/dashboard', label: 'Overview', icon: 'grid' }];
  return <div className="portal-shell">
    <aside className="sidebar">
      <div className="sidebar-brand"><Brand inverse/></div>
      <div className="sidebar-caption">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">
        {navItems.map((item) => <Link key={item.to} to={item.to} className={`nav-link ${location.pathname.startsWith(item.to) ? 'nav-active' : ''}`}><Icon name={item.icon}/><span>{item.label}</span><span className="nav-chevron">›</span></Link>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-rule"/>
        <div className="sidebar-user"><Avatar name={user?.name}/><span><b>{user?.name}</b><small>{(user?.role || '').replaceAll('_', ' ')}</small></span></div>
        <button className="signout-button" onClick={signOut}><span>Sign out</span><span>↗</span></button>
      </div>
    </aside>
    <div className="portal-main">
      <header className="topbar"><div className="breadcrumb"><span>SWM Portal</span><b>/</b><strong>{admin ? 'Administration' : 'Workspace'}</strong></div><div className="topbar-right"><button className="command-trigger" aria-label="Find a page, shortcut Control K" onClick={() => { setQuery(''); setPaletteOpen(true); }}><Icon name="search" size={14}/><span>Find a page</span><kbd>Ctrl K</kbd></button><button className="guide-trigger" onClick={() => setGuideOpen(true)}>Sorting guide</button><span className="secure-chip"><i/> SECURE WORKSPACE</span><button className="topbar-logout" onClick={signOut}>Sign out</button><Avatar name={user?.name}/></div></header>
      <main className="page-content">{flash && <Flash flash={flash} onDismiss={() => setFlash(null)} />}{children}</main>
      <footer className="portal-footer"><span>SWM PORTAL · ORGANIZATION WORKSPACE</span><span>INDIA · IST</span></footer>
    </div>
    <dialog ref={paletteRef} className="workspace-dialog" onClose={() => setPaletteOpen(false)} aria-labelledby="quick-title">
      <div className="dialog-heading"><div><span className="eyebrow">QUICK NAVIGATION</span><h2 id="quick-title">Find a page.</h2></div><button className="dialog-close" onClick={() => setPaletteOpen(false)} aria-label="Close quick navigation">×</button></div>
      <label className="command-input"><Icon name="search" size={17}/><input ref={queryRef} id="quick-nav-input" type="search" placeholder="Search your available pages" value={query} onChange={(event) => setQuery(event.target.value)}/><kbd>ESC</kbd></label>
      <nav className="command-list" aria-label="Available pages">{quickLinks.filter((item) => `${item.label} ${item.detail}`.toLowerCase().includes(query.trim().toLowerCase())).map((item) => <Link key={item.to} to={item.to} onClick={() => setPaletteOpen(false)}><span className="command-icon"><Icon name={admin ? 'people' : 'grid'} size={17}/></span><span><b>{item.label}</b><small>{item.detail}</small></span><Icon name="arrow" size={15}/></Link>)}</nav>
      {!quickLinks.some((item) => `${item.label} ${item.detail}`.toLowerCase().includes(query.trim().toLowerCase())) && <p className="command-empty">No matching pages in your current workspace.</p>}
      <div className="dialog-foot"><span>Only pages available to your role are shown.</span><span>CTRL + K</span></div>
    </dialog>
    <dialog ref={guideRef} className="workspace-dialog guide-dialog" onClose={() => setGuideOpen(false)} aria-labelledby="guide-title">
      <div className="dialog-heading"><div><span className="eyebrow">OPERATIONS REFERENCE</span><h2 id="guide-title">Sort at the source.</h2></div><button className="dialog-close" onClick={() => setGuideOpen(false)} aria-label="Close sorting guide">×</button></div>
      <p className="guide-intro">A practical starting point for keeping material streams separate. Your facility procedures and local collection rules take precedence.</p>
      <div className="guide-topics">
        <details><summary><span>01</span> Organic and food residues</summary><p>Keep biodegradable material separate from dry recyclables. Use the collection or composting route accepted by your organization.</p></details>
        <details><summary><span>02</span> Dry recyclable material</summary><p>Keep suitable paper, cardboard, metal, glass and accepted plastics clean and dry where the local collection route accepts them.</p></details>
        <details><summary><span>03</span> Production and process residues</summary><p>Keep different waste streams identified at the point they arise. Avoid mixing categories that are tracked or handled separately in your site procedure.</p></details>
        <details><summary><span>04</span> Batteries, electronics and special material</summary><p>Keep these streams out of ordinary mixed collection. Follow your site handling procedure and the receiving facility’s acceptance instructions.</p></details>
      </div>
      <div className="guide-disclaimer"><Icon name="file" size={15}/><span>This is general operational guidance, not a regulatory determination or authorization.</span></div>
    </dialog>
  </div>;
}

function Protected({ children, admin = false }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="page-loading"><span className="spinner spinner-dark"/> Checking your workspace…</div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }}/>;
  if (admin && user.role !== 'admin') return <Navigate to="/dashboard" replace/>;
  return <PortalLayout>{children}</PortalLayout>;
}

function DashboardPage() {
  const { user } = useAuth();
  const isClient = user?.role === 'client';
  return <section className="dashboard-page">
    <div className="page-intro"><div><div className="eyebrow">YOUR OPERATIONS DESK</div><h1>Good to see you,<br/><em>{user?.name?.split(' ')[0]}.</em></h1><p className="intro-copy">Your organization workspace is connected and ready for its next step.</p></div><div className="today-card"><span>ACCESS</span><b><i/> ACTIVE</b><small>Account approved</small></div></div>
    <div className="section-heading"><div><span className="eyebrow">WORKSPACE STATUS</span><h2>{isClient ? 'A clear start.' : 'Your role workspace.'}</h2></div></div>
    <article className="empty-workspace">
      <div className="empty-graphic" aria-hidden="true"><div className="empty-ring ring-a"/><div className="empty-ring ring-b"/><div className="empty-center"><Icon name="leaf" size={27}/></div><span className="empty-node node-a"/><span className="empty-node node-b"/><span className="empty-node node-c"/></div>
      <div className="empty-copy"><span className="status-pill"><i/> NO RECORDS YET</span><h3>{isClient ? 'Your compliance record starts here.' : 'Your operational modules are being prepared.'}</h3><p>{isClient ? 'There are no waste disclosures, pickup requests or evidence records linked to your account yet. Once organization onboarding is available, your records and their full history will appear here.' : 'This account is active. Its role-specific workspace and record scope will be enabled as the corresponding operations modules are completed.'}</p><div className="empty-foot"><span><Icon name="lock" size={14}/> PRIVATE TO YOUR ACCOUNT</span><span>ACCOUNT VIEW · NO SUBMISSIONS</span></div></div>
    </article>
    <div className="dashboard-note"><span className="note-number">NOTE</span><p>Regulatory status is based on submitted records and human review. This workspace does not provide official certification or automatic government filing.</p></div>
  </section>;
}

const statusLabel = { pending: 'Awaiting review', active: 'Active', disabled: 'Access paused' };
const statusClass = { pending: 'pending', active: 'active', disabled: 'disabled' };

function ClientDirectory() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [status, setStatus] = useState(searchParams.get('status') || 'all');
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => { setSearch(searchParams.get('search') || ''); setStatus(searchParams.get('status') || 'all'); }, [searchParams]);
  useEffect(() => {
    const timer = setTimeout(async () => {
      setLoading(true); setError('');
      const params = new URLSearchParams(); if (search.trim()) params.set('search', search.trim()); if (status !== 'all') params.set('status', status);
      try { setPayload(await apiGet(`/api/v1/admin/users?${params}`)); }
      catch (caught) { setError(caught.message); }
      finally { setLoading(false); }
    }, 180);
    return () => clearTimeout(timer);
  }, [search, status]);
  function changeFilters(nextSearch, nextStatus) {
    setSearch(nextSearch); setStatus(nextStatus);
    const params = new URLSearchParams(); if (nextSearch.trim()) params.set('search', nextSearch.trim()); if (nextStatus !== 'all') params.set('status', nextStatus);
    setSearchParams(params, { replace: true });
  }
  const counts = payload?.data?.counts || { pending: 0, active: 0, disabled: 0 };
  const clients = payload?.data?.users || [];
  return <section className="directory-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / ACCOUNTS</div><h1>Client accounts<span className="title-period">.</span></h1><p>Review access requests and manage organization accounts.</p></div><span className="record-label">DIRECTORY <b>·</b> LIVE RECORDS</span></div>
    <div className="metric-strip">
      {[['PENDING REVIEW', counts.pending, 'Needs a decision'], ['ACTIVE CLIENTS', counts.active, 'Can sign in'], ['ACCESS PAUSED', counts.disabled, 'Currently disabled']].map(([label, value, note], index) => <article className={`metric-card metric-${index}`} key={label}><span>{label}</span><strong>{loading && !payload ? '—' : value}</strong><small>{note}</small></article>)}
    </div>
    <div className="directory-toolbar"><div><h2>All clients</h2><span>{clients.length} {clients.length === 1 ? 'record' : 'records'} shown</span></div><div className="filter-controls"><label className="search-box"><Icon name="search" size={17}/><input value={search} onChange={(event) => changeFilters(event.target.value, status)} placeholder="Search name or email" aria-label="Search clients"/><kbd>⌕</kbd></label><label className="select-box"><span className="sr-only">Filter by status</span><select value={status} onChange={(event) => changeFilters(search, event.target.value)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="active">Active</option><option value="disabled">Disabled</option></select></label></div></div>
    <div className="directory-table-wrap">
      {error ? <div className="table-state table-error"><p>{error}</p><button className="text-button" onClick={() => setPayload(null)}>Retry</button></div> : loading && !payload ? <div className="table-state"><span className="spinner spinner-dark"/> Loading client records…</div> : clients.length === 0 ? <div className="table-state empty-table"><div className="empty-table-icon"><Icon name="people" size={23}/></div><h3>{search || status !== 'all' ? 'No matching clients' : 'No client accounts yet'}</h3><p>{search || status !== 'all' ? 'Try another search or status filter.' : 'New client access requests will appear here for review.'}</p></div> : <table className="client-table"><thead><tr><th>CLIENT</th><th>ACCESS STATUS</th><th>REQUESTED</th><th className="table-action-head">ACCOUNT</th></tr></thead><tbody>{clients.map((client) => <tr key={client.id}><td><Link className="client-identity" to={`/admin/clients/${client.id}`}><Avatar name={client.name}/><span><b>{client.name}</b><small>{client.email}</small></span></Link></td><td><span className={`status-pill status-${statusClass[client.status]}`}><i/>{statusLabel[client.status]}</span></td><td className="date-cell">{new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(client.created_at))}</td><td className="table-action"><Link to={`/admin/clients/${client.id}`} className="row-link">View file <Icon name="arrow" size={15}/></Link></td></tr>)}</tbody></table>}
      {loading && payload && <div className="refresh-line"><span className="spinner spinner-dark"/> Updating results</div>}
    </div>
    <div className="directory-foot"><span><span className="live-dot"/> UPDATES FROM YOUR DATABASE</span><span>MAXIMUM 100 RESULTS · SEARCH TO REFINE</span></div>
  </section>;
}

function ClientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [client, setClient] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(null);
  async function load() {
    setError('');
    try { const response = await apiGet(`/api/v1/admin/users/${id}`); setClient(response.data.client); }
    catch (caught) { setError(caught.message); }
  }
  useEffect(() => { load(); }, [id]);
  async function setAccountStatus(nextStatus) {
    setBusy(true); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/admin/users/${id}/status`, 'PATCH', { status: nextStatus });
      setFlash({ type: 'success', text: response.message }); await load();
    } catch (caught) { setFlash({ type: 'error', text: caught.message }); }
    finally { setBusy(false); }
  }
  if (error && !client) return <section className="detail-page"><Link to="/admin/clients" className="back-link"><Icon name="back" size={16}/> Back to clients</Link><div className="inline-error">{error}</div></section>;
  if (!client) return <div className="page-loading"><span className="spinner spinner-dark"/> Loading client record…</div>;
  return <section className="detail-page">
    <Link to="/admin/clients" className="back-link"><Icon name="back" size={16}/> Back to clients</Link>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}
    <div className="detail-heading"><div><div className="eyebrow">CLIENT FILE / #{String(client.id).padStart(5, '0')}</div><h1>{client.name}<span className="title-period">.</span></h1><p>Account access and request history.</p></div><span className={`status-pill status-${statusClass[client.status]}`}><i/>{statusLabel[client.status]}</span></div>
    <div className="detail-grid"><article className="detail-card"><div className="detail-card-heading"><span className="eyebrow">ACCOUNT DETAILS</span><span className="detail-icon"><Icon name="people" size={18}/></span></div><dl className="detail-list"><div><dt>Contact name</dt><dd>{client.name}</dd></div><div><dt>Work email</dt><dd><a href={`mailto:${client.email}`}>{client.email}</a></dd></div><div><dt>Account type</dt><dd>Client organization</dd></div><div><dt>Access state</dt><dd>{statusLabel[client.status]}</dd></div><div><dt>Request received</dt><dd>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(client.created_at))} IST</dd></div><div><dt>Last account change</dt><dd>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(client.updated_at))} IST</dd></div></dl></article>
      <aside className="decision-card"><div className="eyebrow">ACCESS DECISION</div><h2>{client.status === 'pending' ? 'Review this request.' : client.status === 'active' ? 'Access is active.' : 'Access is paused.'}</h2><p>{client.status === 'pending' ? 'Approving gives this client permission to sign in. Their account is scoped to client access.' : client.status === 'active' ? 'The client can sign in. Disabling access will revoke protected access on their next request.' : 'This account cannot sign in until access is restored.'}</p><div className="decision-actions">{client.status !== 'active' && <button className="button button-green button-wide" disabled={busy} onClick={() => setAccountStatus('active')}>{busy ? 'Saving…' : client.status === 'pending' ? 'Approve access' : 'Restore access'} <Icon name="arrow" size={16}/></button>}{client.status === 'active' && <button className="button button-outline button-wide" disabled={busy} onClick={() => { if (window.confirm('Pause this client’s access? Their active workspace requests will be rejected.')) setAccountStatus('disabled'); }}>{busy ? 'Saving…' : 'Pause access'}</button>}</div><div className="decision-audit"><Icon name="lock" size={14}/><span>Every approval and access change is recorded in the audit log.</span></div></aside></div>
  </section>;
}

function NotFound() {
  return <section className="not-found"><div className="eyebrow">404 / NOT IN THIS WORKSPACE</div><h1>That page isn’t here.</h1><Link to="/dashboard" className="button button-dark">Go to overview <Icon name="arrow" size={16}/></Link></section>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    apiGet('/api/v1/auth/me').then((response) => setUser(response.data.user)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);
  const value = useMemo(() => ({
    user, loading,
    async login(email, password) {
      const response = await apiMutate('/api/v1/auth/login', 'POST', { email, password });
      replaceCsrfToken(response.data.csrfToken);
      setUser(response.data.user);
      return response.data.user;
    },
    async signup(details) { return apiMutate('/api/v1/auth/signup', 'POST', details); },
    async logout() { await apiMutate('/api/v1/auth/logout', 'POST'); setUser(null); replaceCsrfToken(''); },
  }), [user, loading]);
  return <AuthContext.Provider value={value}><Routes>
    <Route path="/login" element={<LoginPage/>}/>
    <Route path="/signup" element={<SignupPage/>}/>
    <Route path="/dashboard" element={<Protected><DashboardPage/></Protected>}/>
    <Route path="/" element={loading ? <div className="page-loading"><span className="spinner spinner-dark"/> Opening your workspace…</div> : user ? <Navigate to={user.role === 'admin' ? '/admin/clients' : '/dashboard'} replace/> : <Navigate to="/login" replace/>}/>
    <Route path="/admin/clients" element={<Protected admin><ClientDirectory/></Protected>}/>
    <Route path="/admin/clients/:id" element={<Protected admin><ClientDetail/></Protected>}/>
    <Route path="*" element={<Protected><NotFound/></Protected>}/>
  </Routes></AuthContext.Provider>;
}
