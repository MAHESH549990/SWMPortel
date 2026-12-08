import { useEffect, useMemo, useRef, useState, createContext, useContext } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiGet, apiMutate, apiUpload, replaceCsrfToken } from './api.js';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft, faArrowRight, faBorderAll, faCheck, faEye, faEyeSlash, faFileLines, faGear, faLeaf, faLock, faMagnifyingGlass, faUsers } from '@fortawesome/free-solid-svg-icons';

const AuthContext = createContext(null);
const useAuth = () => useContext(AuthContext);

const iconSet = {
  leaf: faLeaf, grid: faBorderAll, people: faUsers, file: faFileLines, settings: faGear,
  search: faMagnifyingGlass, arrow: faArrowRight, lock: faLock, check: faCheck,
  back: faArrowLeft, eye: faEye, 'eye-slash': faEyeSlash,
};

function Icon({ name, size = 18 }) {
  return <FontAwesomeIcon icon={iconSet[name] || faFileLines} style={{ fontSize: size }} aria-hidden="true"/>;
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
        <div className="story-kicker">WASTE MANAGEMENT OPERATIONS</div>
        <h1>Every waste<br/>stream. <em>In view.</em></h1>
        <p>Facility records, disposal plans and review decisions brought together in one working portal.</p>
        <div className="story-lines" aria-label="Portal capabilities">
          <div><b>01</b><span>Facility records</span><small>One company profile for each client.</small></div>
          <div><b>02</b><span>Waste stream register</span><small>Category, disposal route and estimates.</small></div>
          <div><b>03</b><span>Review history</span><small>Changes stay linked to a decision.</small></div>
        </div>
      </div>
      <div className="story-foot"><span>CLIENT AND ADMINISTRATOR ACCESS</span><span>INDIA · IST</span></div>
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
      <button type="button" className="reveal-button" onClick={() => setShow((current) => !current)} aria-label={show ? 'Hide password' : 'Show password'}><Icon name={show ? 'eye-slash' : 'eye'} size={16}/></button>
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
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : user.role === 'driver' ? '/driver/pickups' : '/dashboard'} replace/>;
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const signedIn = await login(email, password);
      navigate(signedIn.role === 'admin' ? '/admin' : signedIn.role === 'driver' ? '/driver/pickups' : '/dashboard', { replace: true, state: { flash: { type: 'success', text: `Welcome back, ${signedIn.name}.` } } });
    } catch (caught) { setError(caught.message || 'Sign in could not be completed.'); }
    finally { setBusy(false); }
  }
  return <AuthFrame mode="login">
    <Flash flash={error ? { type: 'error', text: error } : notice} onDismiss={() => { setError(''); setNotice(null); }}/>
    <form className="auth-form" onSubmit={submit}>
      <label className="field"><span>Work email</span><span className="input-wrap"><span className="field-icon">@</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" placeholder="name@organization.com" required maxLength={190}/></span></label>
      <PasswordField label="Password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password"/>
      <div className="form-meta"><span>Use your approved organization account.</span></div>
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
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace/>;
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
  const driver = user?.role === 'driver';
  const quickLinks = driver
    ? [{ to: '/driver/pickups', label: 'My pickups', detail: 'View collection work assigned to you' }]
    : admin
    ? [{ to: '/admin', label: 'Administration overview', detail: 'Client counts and pending work' }, { to: '/admin/clients', label: 'Client accounts', detail: 'Search and manage client access' }, { to: '/admin/drivers', label: 'Driver accounts', detail: 'Create and manage pickup staff access' }, { to: '/admin/waste/reviews', label: 'Waste reviews', detail: 'Review Form 2 disclosures' }, { to: '/admin/waste/settings', label: 'Waste setup', detail: 'Manage categories and custom fields' }, { to: '/admin/documents', label: 'Statutory documents', detail: 'Review Form 4 approvals and renewals' }, { to: '/admin/daily-waste-logs', label: 'Daily waste records', detail: 'Review measured client waste entries' }]
    : [{ to: '/dashboard', label: 'Workspace overview', detail: 'View your account workspace' }, { to: '/client/profile', label: 'Company profile', detail: 'Complete industrial onboarding' }, { to: '/client/waste-disclosures', label: 'Waste disclosures', detail: 'Submit Form 2 waste streams' }, { to: '/client/daily-waste-logs', label: 'Daily waste log', detail: 'Record measured daily generation' }, { to: '/client/documents', label: 'Statutory documents', detail: 'Upload and track Form 4 records' }];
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
  const navItems = driver
    ? [{ to: '/driver/pickups', label: 'My pickups', icon: 'file' }]
    : admin
    ? [{ to: '/admin', label: 'Overview', icon: 'grid' }, { to: '/admin/clients', label: 'Client accounts', icon: 'people' }, { to: '/admin/drivers', label: 'Driver accounts', icon: 'people' }, { to: '/admin/documents', label: 'Statutory documents', icon: 'file' }, { to: '/admin/daily-waste-logs', label: 'Daily waste records', icon: 'file' }, { to: '/admin/waste/reviews', label: 'Waste reviews', icon: 'file' }, { to: '/admin/waste/settings', label: 'Waste setup', icon: 'settings' }]
    : [{ to: '/dashboard', label: 'Overview', icon: 'grid' }, { to: '/client/profile', label: 'Company profile', icon: 'file' }, { to: '/client/waste-disclosures', label: 'Waste disclosures', icon: 'file' }, { to: '/client/daily-waste-logs', label: 'Daily waste log', icon: 'file' }, { to: '/client/documents', label: 'Statutory documents', icon: 'file' }];
  return <div className="portal-shell">
    <aside className="sidebar">
      <div className="sidebar-brand"><Brand inverse/></div>
      <div className="sidebar-caption">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">
        {navItems.map((item) => { const active = item.to === '/admin' ? location.pathname === '/admin' : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`); return <Link key={item.to} to={item.to} className={`nav-link ${active ? 'nav-active' : ''}`}><Icon name={item.icon}/><span>{item.label}</span><span className="nav-chevron">›</span></Link>; })}
        <button className="nav-link guide-nav-link" onClick={() => setGuideOpen(true)}><Icon name="leaf"/><span>Waste handling reference</span><span className="nav-chevron">›</span></button>
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-rule"/>
        <div className="sidebar-user"><Avatar name={user?.name}/><span><b>{user?.name}</b><small>{(user?.role || '').replaceAll('_', ' ')}</small></span></div>
        <button className="signout-button" onClick={signOut}><span>Sign out</span><span>↗</span></button>
      </div>
    </aside>
    <div className="portal-main">
      <header className="topbar"><div className="breadcrumb"><span>SWM Portal</span><b>/</b><strong>{admin ? 'Administration' : 'Workspace'}</strong></div><div className="topbar-right"><span className="secure-chip"><i/> SECURE WORKSPACE</span><button className="topbar-logout" onClick={signOut}>Sign out</button><Avatar name={user?.name}/></div></header>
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
    <dialog ref={guideRef} className="workspace-dialog waste-reference-dialog" onClose={() => setGuideOpen(false)} aria-labelledby="guide-title">
      <div className="dialog-heading"><div><span className="eyebrow">FIELD REFERENCE</span><h2 id="guide-title">Waste handling reference</h2></div><button className="dialog-close" onClick={() => setGuideOpen(false)} aria-label="Close waste handling reference">×</button></div>
      <p className="guide-intro">Keep material streams identifiable from the point they arise through collection and handoff.</p>
      <div className="reference-list">
        <article><span>ORGANIC</span><p>Keep food and biodegradable residues separate from dry recyclables. Follow the facility’s collection or composting route.</p></article>
        <article><span>DRY RECYCLABLES</span><p>Keep paper, cardboard, metal, glass and accepted plastics sorted according to the receiving route.</p></article>
        <article><span>PROCESS RESIDUES</span><p>Track each distinct process stream separately where site procedures require separate handling.</p></article>
        <article><span>SPECIAL STREAMS</span><p>Keep batteries, electronics and other specially handled materials out of ordinary mixed collection.</p></article>
      </div>
      <div className="guide-disclaimer"><Icon name="file" size={15}/><span>General operational guidance only. Follow approved facility procedures and applicable requirements.</span></div>
    </dialog>
  </div>;
}

function Protected({ children, admin = false, client = false, role = null }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="page-loading"><span className="spinner spinner-dark"/> Checking your workspace…</div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }}/>;
  if (admin && user.role !== 'admin') return <Navigate to="/dashboard" replace/>;
  if (client && user.role !== 'client') return <Navigate to={user.role === 'admin' ? '/admin' : user.role === 'driver' ? '/driver/pickups' : '/dashboard'} replace/>;
  if (role && user.role !== role) return <Navigate to={user.role === 'admin' ? '/admin' : user.role === 'driver' ? '/driver/pickups' : '/dashboard'} replace/>;
  return <PortalLayout>{children}</PortalLayout>;
}

function AdminDashboard() {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [flash, setFlash] = useState(null);
  async function load() {
    setError('');
    try { const response = await apiGet('/api/v1/admin/overview'); setSummary(response.data); }
    catch (caught) { setError(caught.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function approve(id) {
    setBusyId(id); setFlash(null);
    try { const response = await apiMutate(`/api/v1/admin/users/${id}/status`, 'PATCH', { status: 'active' }); setFlash({ type: 'success', text: response.message }); await load(); }
    catch (caught) { setFlash({ type: 'error', text: caught.message }); }
    finally { setBusyId(null); }
  }
  const counts = summary?.counts || { total: 0, active: 0, pending: 0, disabled: 0 };
  const total = counts.total || 0;
  return <section className="admin-overview">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / OVERVIEW</div><h1>Organization overview<span className="title-period">.</span></h1><p>Live client access, onboarding reviews and recent registrations.</p></div><span className="record-label">DATABASE SUMMARY · INDIA / IST</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}
    {error && <div className="overview-error"><span>{error}</span><button className="text-button" onClick={load}>Retry</button></div>}
    <div className="overview-metrics">
      {[
        { label: 'TOTAL CLIENTS', value: counts.total, hint: counts.total ? 'Registered client accounts' : 'No client accounts registered', to: '/admin/clients?status=all', tone: 'forest' },
        { label: 'ACTIVE', value: counts.active, hint: counts.active ? 'Accounts can sign in' : 'No active accounts', to: '/admin/clients?status=active', tone: 'green' },
        { label: 'PENDING ACCESS', value: counts.pending, hint: counts.pending ? 'Awaiting account approval' : 'No requests await approval', to: '/admin/clients?status=pending', tone: 'amber' },
        { label: 'PROFILE REVIEWS', value: summary?.profileReviewsPending || 0, hint: summary?.profileReviewsPending ? 'Form 1 requests awaiting review' : 'No Form 1 requests to review', to: '#profile-reviews', tone: 'blue' },
        { label: 'WASTE REVIEWS', value: summary?.wasteReviewsPending || 0, hint: summary?.wasteReviewsPending ? 'Form 2 requests awaiting review' : 'No Form 2 requests to review', to: '/admin/waste/reviews', tone: 'amber' },
        { label: 'DELIVERY STAFF', value: counts.drivers_active || 0, hint: `${counts.drivers_total || 0} total · ${counts.drivers_active || 0} active and ready for assignment`, to: '/admin/drivers', tone: 'green' },
        { label: 'DISABLED', value: counts.disabled, hint: counts.disabled ? 'Access is paused' : 'No paused accounts', to: '/admin/clients?status=disabled', tone: 'gray' },
      ].map((item) => <Link key={item.label} className={`overview-metric tone-${item.tone}`} to={item.to}><span>{item.label}</span><strong>{loading || !summary ? '—' : item.value}</strong><small>{item.hint}</small><i aria-hidden="true">↗</i></Link>)}
    </div>
    <div className="overview-columns">
      <section className="overview-panel"><div className="overview-panel-head"><div><span className="eyebrow">ACTION REQUIRED</span><h2>Access requests</h2><p>Approve client accounts before they can sign in.</p></div><Link className="text-link" to="/admin/clients?status=pending">Open queue <Icon name="arrow" size={14}/></Link></div>
        {loading && !summary ? <div className="overview-empty">Loading access requests…</div> : summary?.pendingAccounts?.length ? <div className="overview-list">{summary.pendingAccounts.map((item) => <div className="overview-row" key={item.id}><Avatar name={item.name}/><Link className="overview-person" to={`/admin/clients/${item.id}`}><b>{item.name}</b><small>{item.email} · {new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',timeZone:'Asia/Kolkata'}).format(new Date(item.created_at))}</small></Link><button className="approve-mini" disabled={busyId === item.id} onClick={() => approve(item.id)}>{busyId === item.id ? 'Saving…' : 'Approve'} <Icon name="check" size={13}/></button></div>)}</div> : <div className="overview-empty"><b>Queue is clear</b><span>No client account approvals are waiting.</span></div>}
      </section>
      <section className="overview-panel account-mix-panel"><div className="overview-panel-head"><div><span className="eyebrow">ACCOUNT MIX</span><h2>Access by status</h2></div><Link className="panel-more" to="/admin/clients" aria-label="View client directory">↗</Link></div>
        <div className="mix-total"><strong>{loading || !summary ? '—' : total}</strong><span>client accounts</span></div>
        <div className="mix-bar" role="img" aria-label={`Of ${total} clients: ${counts.active} active, ${counts.pending} pending, ${counts.disabled} disabled`}>{total > 0 && <><i className="mix-active" style={{ width: `${counts.active / total * 100}%` }}/><i className="mix-pending" style={{ width: `${counts.pending / total * 100}%` }}/><i className="mix-disabled" style={{ width: `${counts.disabled / total * 100}%` }}/></>}</div>
        <div className="mix-legend-list"><div><i className="mix-active"/>Active<strong>{summary ? counts.active : '—'}</strong></div><div><i className="mix-pending"/>Pending<strong>{summary ? counts.pending : '—'}</strong></div><div><i className="mix-disabled"/>Disabled<strong>{summary ? counts.disabled : '—'}</strong></div></div>
      </section>
    </div>
    <div className="overview-columns overview-columns-bottom">
      <section className="overview-panel" id="profile-reviews"><div className="overview-panel-head"><div><span className="eyebrow">FORM 1 / CLIENT MASTER</span><h2>Profile reviews</h2><p>Submitted company profile and change requests.</p></div></div>
        {loading && !summary ? <div className="overview-empty">Loading profile requests…</div> : summary?.pendingProfiles?.length ? <div className="overview-list">{summary.pendingProfiles.map((item) => <div className="overview-row profile-review-row" key={item.requestId}><span className="review-index">F1</span><Link className="overview-person" to={`/admin/clients/${item.clientUserId}`}><b>{item.company_name || item.name}</b><small>{item.request_type === 'initial' ? 'Initial profile' : 'Profile changes'} · {item.email}</small></Link><Link className="row-link" to={`/admin/clients/${item.clientUserId}`}>Review <Icon name="arrow" size={14}/></Link></div>)}</div> : <div className="overview-empty"><b>No profile reviews pending</b><span>New Form 1 submissions appear here.</span></div>}
      </section>
      <section className="overview-panel" id="waste-reviews"><div className="overview-panel-head"><div><span className="eyebrow">FORM 2 / WASTE REGISTER</span><h2>Waste disclosure reviews</h2><p>Review category, generation estimates and disposal plans.</p></div><Link className="text-link" to="/admin/waste/reviews">Open queue <Icon name="arrow" size={14}/></Link></div>
        {loading && !summary ? <div className="overview-empty">Loading waste requests…</div> : summary?.pendingWaste?.length ? <div className="overview-list">{summary.pendingWaste.map((item) => <div className="overview-row profile-review-row" key={item.requestId}><span className="review-index">F2</span><Link className="overview-person" to="/admin/waste/reviews"><b>{item.category_name}</b><small>{item.client_name} · {item.request_type === 'initial' ? 'Initial disclosure' : 'Proposed change'}</small></Link><Link className="row-link" to="/admin/waste/reviews">Review <Icon name="arrow" size={14}/></Link></div>)}</div> : <div className="overview-empty"><b>No waste disclosure reviews pending</b><span>New Form 2 submissions will appear here.</span></div>}
      </section>
      <section className="overview-panel recent-overview"><div className="overview-panel-head"><div><span className="eyebrow">LATEST REGISTRATIONS</span><h2>Recent clients</h2></div><Link className="text-link" to="/admin/clients">Directory <Icon name="arrow" size={14}/></Link></div>
        {loading && !summary ? <div className="overview-empty">Loading recent clients…</div> : summary?.recentClients?.length ? <div className="overview-list">{summary.recentClients.map((item) => <div className="overview-row" key={item.id}><Avatar name={item.name}/><Link className="overview-person" to={`/admin/clients/${item.id}`}><b>{item.name}</b><small>{item.email}</small></Link><span className={`status-pill status-${statusClass[item.status]}`}><i/>{statusLabel[item.status]}</span></div>)}</div> : <div className="overview-empty"><b>No client accounts yet</b><span>Registrations will show here.</span></div>}
      </section>
    </div>
  </section>;
}

function DashboardPage() {
  const { user } = useAuth();
  const [overview, setOverview] = useState(null);
  const [wasteOverview, setWasteOverview] = useState(null);
  const [wasteError, setWasteError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    apiGet('/api/v1/clients/me/profile').then((response) => setOverview(response.data)).catch((caught) => setError(caught.message)).finally(() => setLoading(false));
    apiGet('/api/v1/clients/me/waste-disclosures').then((response) => setWasteOverview(response.data)).catch((caught) => setWasteError(caught.message));
  }, []);
  const profile = overview?.profile;
  const completed = profile ? [profile.companyName, profile.address, profile.productsManufactured, profile.productionCapacity !== null, profile.productionCapacityUnit, profile.cpcbPortalId, profile.manpower !== null, profile.contacts?.[0]?.name, profile.contacts?.[0]?.mobile].filter(Boolean).length : 0;
  const completion = Math.round(completed / 9 * 100);
  const profileStatus = profile?.onboardingStatus || 'not_started';
  const statusText = { not_started: 'Not started', draft: 'Draft saved', pending_review: 'In review', approved: 'Approved', changes_requested: 'Changes requested' }[profileStatus];
  return <section className="dashboard-page">
    <div className="page-title-row client-home-title"><div><div className="eyebrow">CLIENT WORKSPACE / OVERVIEW</div><h1>Welcome back, {user?.name?.split(' ')[0]}<span className="title-period">.</span></h1><p>Your account and company onboarding status at a glance.</p></div><span className="status-pill status-active"><i/>ACCOUNT ACTIVE</span></div>
    {error && <div className="overview-error"><span>{error}</span><button className="text-button" onClick={() => { setLoading(true); apiGet('/api/v1/clients/me/profile').then((r)=>setOverview(r.data)).catch((e)=>setError(e.message)).finally(()=>setLoading(false)); }}>Retry</button></div>}
    <div className="client-summary-grid">
      <article className="client-summary-card client-profile-progress"><div><span className="eyebrow">COMPANY PROFILE</span><span className={`status-pill status-${profileStatus === 'approved' ? 'active' : profileStatus === 'pending_review' ? 'pending' : 'disabled'}`}><i/>{statusText}</span></div><strong>{loading || error ? '—' : `${completion}%`}</strong><p>{profile ? `${completed} of 9 required profile details completed` : error ? 'Profile progress is unavailable.' : 'Start your industrial onboarding details.'}</p><div className="progress-track"><i style={{ width: `${loading || error ? 0 : completion}%` }}/></div><Link to="/client/profile" className="row-link">{profile ? 'Open company profile' : 'Complete company profile'} <Icon name="arrow" size={15}/></Link></article>
      <article className="client-summary-card"><span className="eyebrow">ADMINISTRATOR REVIEW</span><strong className="summary-status-text">{loading || !overview ? '—' : overview.pendingRequest ? 'In review' : overview.lastReview?.status === 'rejected' ? 'Action needed' : overview.lastReview?.status === 'approved' ? 'Approved' : 'No request'}</strong><p>{overview?.pendingRequest ? 'Your profile request is awaiting a decision.' : overview?.lastReview?.status === 'rejected' ? (overview.lastReview.review_remarks || 'Please review the requested changes.') : 'Your most recent company profile review status.'}</p><Link to="/client/profile" className="row-link">View review status <Icon name="arrow" size={15}/></Link></article>
      <article className="client-summary-card"><div><span className="eyebrow">FORM 2 / WASTE STREAMS</span><small className="record-label">{wasteOverview?.disclosures?.length || 0} recorded</small></div><strong>{wasteError ? '—' : wasteOverview ? wasteOverview.disclosures.filter((item) => item.status === 'approved').length : '—'}</strong><p>{wasteError ? 'Waste register is unavailable.' : `${wasteOverview?.disclosures?.filter((item) => item.status === 'approved').length || 0} approved · ${wasteOverview?.disclosures?.filter((item) => item.status === 'pending_review' || item.latestRequest?.requestStatus === 'pending').length || 0} in review`}</p><Link to="/client/waste-disclosures" className="row-link">Open waste register <Icon name="arrow" size={15}/></Link></article>
      <article className="client-summary-card"><span className="eyebrow">ACCOUNT PROFILE</span><strong className="summary-status-text">{user?.name}</strong><p>{user?.email}</p><div className="summary-secondary">Client organization · Authorized workspace access</div></article>
    </div>
    <section className="client-next-step"><div className="next-step-label"><span className="eyebrow">YOUR NEXT STEP</span><span className="next-step-number">01</span></div><div><h2>{profileStatus === 'approved' ? (wasteOverview?.disclosures?.length ? 'Review your waste register.' : 'Record your facility waste streams.') : 'Complete your company profile.'}</h2><p>{profileStatus === 'pending_review' ? 'Your submission is with an administrator. You’ll see the decision and any review remarks here.' : profileStatus === 'approved' ? 'Keep one disclosure for each waste category, with its estimate, disposal route and collection trigger.' : 'Add facility details and contacts so your organization administrator can review the client master record.'}</p></div><Link to={profileStatus === 'approved' ? '/client/waste-disclosures' : '/client/profile'} className="button button-dark">{profileStatus === 'pending_review' ? 'View submission' : profileStatus === 'approved' ? (wasteOverview?.disclosures?.length ? 'Open Form 2' : 'Start Form 2') : 'Open Form 1'} <Icon name="arrow" size={16}/></Link></section>
    <div className="dashboard-note"><span className="note-number">NOTE</span><p>Operational and regulatory summaries will reflect submitted records once those modules are available. This workspace does not provide official certification or automatic government filing.</p></div>
  </section>;
}

function indiaDateInput() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function ClientDailyWasteLogsPage() {
  const [logs, setLogs] = useState([]);
  const [streams, setStreams] = useState([]);
  const [pickups, setPickups] = useState([]);
  const [pickupSelection, setPickupSelection] = useState({});
  const [desiredPickupDate, setDesiredPickupDate] = useState('');
  const [disclosureId, setDisclosureId] = useState('');
  const [measuredOn, setMeasuredOn] = useState(indiaDateInput());
  const [weight, setWeight] = useState('');
  const [moisture, setMoisture] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pickupError, setPickupError] = useState('');
  const [flash, setFlash] = useState(null);
  const [confirmationIssueId, setConfirmationIssueId] = useState(null);
  const [confirmationRemarks, setConfirmationRemarks] = useState('');
  async function load() {
    setError('');
    setPickupError('');
    const [logResult, disclosureResult, pickupResult] = await Promise.allSettled([
      apiGet('/api/v1/clients/me/daily-waste-logs'),
      apiGet('/api/v1/clients/me/waste-disclosures'),
      apiGet('/api/v1/clients/me/pickups'),
    ]);
    if (logResult.status === 'fulfilled') {
      const availableById = new Map(pickupResult.status === 'fulfilled' ? (pickupResult.value.data.logs || []).map((log) => [String(log.id), log.availableWeightKg]) : []);
      setLogs((logResult.value.data.logs || []).map((log) => ({ ...log, categoryName: log.category_name, measuredOn: log.measured_on, availableWeightKg: availableById.get(String(log.id)) || 0 })));
      setPickupSelection((current) => Object.fromEntries(Object.entries(current).filter(([id]) => Number(availableById.get(id) || 0) > 0)));
    } else setError(logResult.reason.message);
    if (disclosureResult.status === 'fulfilled') {
      const approvedStreams = (disclosureResult.value.data.disclosures || []).filter((item) => item.status === 'approved');
      setStreams(approvedStreams);
      setDisclosureId((current) => approvedStreams.some((item) => String(item.id) === current) ? current : String(approvedStreams[0]?.id || ''));
    } else setError((current) => current ? `${current} ${disclosureResult.reason.message}` : disclosureResult.reason.message);
    if (pickupResult.status === 'fulfilled') setPickups(pickupResult.value.data.pickups || []);
    else { setPickupError(pickupResult.reason.message); setPickups([]); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate('/api/v1/clients/me/daily-waste-logs', 'POST', {
        disclosureId: Number(disclosureId), measuredOn, measuredWeightKg: Number(weight),
        moisturePercent: moisture === '' ? null : Number(moisture), notes,
      });
      setFlash({ type: 'success', text: response.message });
      setWeight(''); setMoisture(''); setNotes('');
      await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  async function submitPickup(event) {
    event.preventDefault(); setBusy(true); setError(''); setFlash(null);
    const allocations = Object.entries(pickupSelection).filter(([, amount]) => Number(amount) > 0).map(([dailyLogId, requestedWeightKg]) => ({ dailyLogId: Number(dailyLogId), requestedWeightKg: Number(requestedWeightKg) }));
    if (!allocations.length) { setBusy(false); setError('Select a measured record and enter the requested collection weight.'); return; }
    try {
      const response = await apiMutate('/api/v1/clients/me/pickups', 'POST', { desiredDate: desiredPickupDate || null, allocations });
      setFlash({ type: 'success', text: response.message }); setPickupSelection({}); setDesiredPickupDate(''); await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  async function cancelPickup(pickupId) {
    setBusy(true); setError(''); setFlash(null);
    try { const response = await apiMutate(`/api/v1/clients/me/pickups/${pickupId}/cancel`, 'PATCH', {}); setFlash({ type: 'success', text: response.message }); await load(); }
    catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  async function confirmPickup(pickupId, decision) {
    setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/clients/me/pickups/${pickupId}/confirm`, 'PATCH', { decision, remarks: decision === 'disputed' ? confirmationRemarks : '' });
      setFlash({ type: 'success', text: response.message }); setConfirmationIssueId(null); setConfirmationRemarks(''); await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  return <section className="waste-page daily-log-page">
    <div className="page-title-row"><div><div className="eyebrow">CLIENT OPERATIONS / FORM 3</div><h1>Daily waste log<span className="title-period">.</span></h1><p>Record measured generation for an approved waste stream. Each entry is retained as an operational record.</p></div><span className="record-label">WEIGHT IN KG · INDIA / IST</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{ type: 'error', text: error }} onDismiss={() => setError('')}/>}
    <section className="waste-editor daily-log-editor">
      <div className="waste-editor-head"><div><span className="eyebrow">NEW MEASUREMENT</span><h2>Record a daily entry</h2><p>Use the measured weight for the selected approved stream. Estimated Form 2 values remain separate.</p></div></div>
      {!loading && streams.length === 0 ? <div className="waste-empty waste-empty-full"><b>No approved waste stream yet</b><span>Submit a Form 2 disclosure and wait for administrator approval before adding measured daily records.</span><Link to="/client/waste-disclosures" className="button button-outline">Open waste disclosures <Icon name="arrow" size={15}/></Link></div> : <form className="daily-log-form" onSubmit={submit}>
        <div className="waste-fields">
          <label className="profile-field"><span>Waste stream <b>*</b></span><select required value={disclosureId} onChange={(event) => setDisclosureId(event.target.value)} disabled={loading || busy || !streams.length}><option value="">Choose an approved stream</option>{streams.map((item) => <option value={item.id} key={item.id}>{item.categoryName}</option>)}</select></label>
          <label className="profile-field"><span>Measurement date <b>*</b></span><input type="date" required max={indiaDateInput()} value={measuredOn} onChange={(event) => setMeasuredOn(event.target.value)} disabled={busy}/></label>
          <label className="profile-field"><span>Measured generation <b>*</b></span><div className="unit-input"><input type="number" min="0.001" max="1000000000" step="0.001" required value={weight} onChange={(event) => setWeight(event.target.value)} placeholder="0.000" disabled={busy}/><span>kg</span></div></label>
          <label className="profile-field"><span>Moisture content</span><div className="unit-input"><input type="number" min="0" max="100" step="0.01" value={moisture} onChange={(event) => setMoisture(event.target.value)} placeholder="Optional" disabled={busy}/><span>%</span></div></label>
          <label className="profile-field waste-span"><span>Record notes</span><textarea rows="3" maxLength="1000" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional context for this measurement" disabled={busy}/></label>
        </div>
        <div className="waste-form-actions"><span>Submitted records are immutable. Contact an administrator if a measurement needs correction.</span><div><button className="button button-green" disabled={busy || loading || !streams.length}>{busy ? 'Recording…' : 'Save daily record'} <Icon name="check" size={15}/></button></div></div>
      </form>}
    </section>
    <section className="daily-log-history"><div className="waste-toolbar"><div><span className="eyebrow">RECENT ACTIVITY</span><h2>Recorded measurements</h2><p>Latest 100 entries for your organization.</p></div><span className="status-pill status-active">{logs.length} {logs.length === 1 ? 'record' : 'records'}</span></div>
      {loading ? <div className="waste-empty">Loading daily records…</div> : logs.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>DATE</th><th>WASTE STREAM</th><th>MEASURED</th><th>MOISTURE</th><th>NOTES</th></tr></thead><tbody>{logs.map((item) => <tr key={item.id}><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(`${String(item.measured_on).slice(0,10)}T00:00:00+05:30`))}</td><td><b>{item.category_name}</b></td><td>{Number(item.measuredWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</td><td>{item.moisturePercent == null ? '—' : `${item.moisturePercent}%`}</td><td>{item.notes || '—'}</td></tr>)}</tbody></table></div> : <div className="waste-empty waste-empty-full"><b>No daily records yet</b><span>Once a Form 2 waste stream is approved, add measurements here to build the facility’s daily record.</span></div>}
    </section>
    <section className="daily-log-history pickup-request-section"><div className="waste-toolbar"><div><span className="eyebrow">FORM 3 / COLLECTION</span><h2>Request a pickup</h2><p>Request collection against measured waste. Each source record can only be allocated up to its available measured weight.</p></div></div>
      {pickupError && <><Flash flash={{ type: 'error', text: pickupError }}/><p className="pickup-driver-note">Pickup scheduling needs migrations 005 through 008. Apply the missing migration to the same database the server uses, then refresh this page.</p></>}
      <form className="pickup-request-form" onSubmit={submitPickup}>
        <div className="pickup-available-list">{logs.filter((log) => log.availableWeightKg > 0).map((log) => <label className="pickup-source-row" key={log.id}><span><b>{log.categoryName}</b><small>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(`${String(log.measuredOn).slice(0,10)}T00:00:00+05:30`))} · {Number(log.availableWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg available</small></span><span className="unit-input"><input aria-label={`Requested collection weight for ${log.categoryName}`} type="number" min="0" max={log.availableWeightKg} step="0.001" placeholder="0.000" value={pickupSelection[log.id] || ''} onChange={(event) => setPickupSelection((current) => ({ ...current, [log.id]: event.target.value }))} disabled={busy || Boolean(pickupError)}/><i>kg</i></span></label>)}
          {!loading && logs.every((log) => log.availableWeightKg <= 0) && <div className="waste-empty"><b>No measured quantity is available</b><span>Add a daily measurement first, or wait until an existing request is cancelled.</span></div>}
        </div>
        {!pickupError && <div className="pickup-request-actions"><label className="profile-field"><span>Preferred collection date <small>Optional</small></span><input type="date" min={indiaDateInput()} value={desiredPickupDate} onChange={(event) => setDesiredPickupDate(event.target.value)} disabled={busy}/></label><button className="button button-green" disabled={busy || loading || logs.every((log) => log.availableWeightKg <= 0)}>{busy ? 'Submitting…' : 'Submit pickup request'} <Icon name="arrow" size={15}/></button></div>}
      </form>
      <div className="waste-toolbar pickup-history-heading"><div><span className="eyebrow">REQUEST HISTORY</span><h2>Collection requests</h2></div><span className="status-pill status-active">{pickups.length} {pickups.length === 1 ? 'request' : 'requests'}</span></div>
      {loading ? <div className="waste-empty">Loading pickup requests…</div> : pickupError ? null : pickups.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>REQUEST</th><th>STATUS</th><th>WEIGHT</th><th>DRIVER / VEHICLE</th><th>SCHEDULE</th><th>ACTION</th></tr></thead><tbody>{pickups.map((pickup) => <tr key={pickup.id}><td>#{pickup.id}<small className="table-subline">{pickup.logCount} measured source{Number(pickup.logCount) === 1 ? '' : 's'}</small></td><td><span className={`status-pill ${['assigned','driver_picked','supervisor_reviewed','completed'].includes(pickup.status) ? 'status-active' : ''}`}>{pickup.status.replaceAll('_', ' ')}</span></td><td>{Number(pickup.requestedWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg{pickup.actualWeightKg != null && <small className="table-subline">Driver reports {Number(pickup.actualWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg · client {pickup.client_confirmation_status?.replaceAll('_',' ') || 'pending'}</small>}{pickup.client_confirmation_remarks && <small className="table-subline">Client note: {pickup.client_confirmation_remarks}</small>}</td><td>{pickup.driver_name || 'Awaiting assignment'}{pickup.vehicle_number && <small className="table-subline">{pickup.vehicle_number}</small>}</td><td>{pickup.scheduled_at ? new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(pickup.scheduled_at)) : pickup.desired_date ? String(pickup.desired_date).slice(0,10) : 'Not scheduled'}</td><td className="pickup-client-actions">{pickup.photoUploaded && <a className="pickup-photo-link" href={`/api/v1/pickup-evidence/${pickup.id}/photo`} target="_blank" rel="noreferrer">Photo</a>}{pickup.status === 'requested' && <button className="button button-outline pickup-cancel-button" disabled={busy} onClick={() => cancelPickup(pickup.id)}>Cancel</button>}{pickup.status === 'supervisor_reviewed' && pickup.client_confirmation_status === 'pending' && <><button className="button button-green pickup-cancel-button" disabled={busy} onClick={() => confirmPickup(pickup.id,'confirmed')}>Confirm received</button><button className="text-button" disabled={busy} onClick={() => { setConfirmationIssueId(confirmationIssueId === pickup.id ? null : pickup.id); setConfirmationRemarks(''); }}>Report an issue</button>{confirmationIssueId === pickup.id && <div className="pickup-dispute-form"><label className="profile-field"><span>What needs review?</span><textarea rows="2" maxLength="1000" required value={confirmationRemarks} onChange={(event)=>setConfirmationRemarks(event.target.value)}/></label><button className="button button-outline pickup-cancel-button" disabled={busy || !confirmationRemarks.trim()} onClick={() => confirmPickup(pickup.id,'disputed')}>Send issue to admin</button></div>}</>}</td></tr>)}</tbody></table></div> : <div className="waste-empty"><span>No pickup requests have been submitted.</span></div>}
    </section>
  </section>;
}

function AdminDailyWasteLogsPage() {
  const [logs, setLogs] = useState([]);
  const [pickups, setPickups] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [assignments, setAssignments] = useState({});
  const [busyPickupId, setBusyPickupId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pickupError, setPickupError] = useState('');
  const [flash, setFlash] = useState(null);
  async function load() {
    setError('');
    setPickupError('');
    const [logResult, pickupResult] = await Promise.allSettled([apiGet('/api/v1/admin/daily-waste-logs?limit=50'), apiGet('/api/v1/admin/pickups')]);
    if (logResult.status === 'fulfilled') setLogs(logResult.value.data.logs || []);
    else setError(logResult.reason.message);
    if (pickupResult.status === 'fulfilled') { setPickups(pickupResult.value.data.pickups || []); setDrivers(pickupResult.value.data.drivers || []); }
    else { setPickupError(pickupResult.reason.message); setPickups([]); setDrivers([]); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);
  async function assignPickup(event, pickup) {
    event.preventDefault(); setBusyPickupId(pickup.id); setError(''); setFlash(null);
    const assignment = assignments[pickup.id] || {};
    try {
      const response = await apiMutate(`/api/v1/admin/pickups/${pickup.id}/assign`, 'PATCH', {
        driverUserId: Number(assignment.driverUserId), vehicleNumber: assignment.vehicleNumber || '',
        scheduledAt: assignment.scheduledAt ? new Date(assignment.scheduledAt).toISOString() : '',
      });
      setFlash({ type: 'success', text: response.message }); await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusyPickupId(null); }
  }
  async function reviewPickup(event, pickup, decision) {
    event.preventDefault(); setBusyPickupId(pickup.id); setError(''); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/admin/pickups/${pickup.id}/review`, 'PATCH', { decision, remarks: assignments[pickup.id]?.reviewRemarks || '' });
      setFlash({ type: 'success', text: response.message }); await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusyPickupId(null); }
  }
  return <section className="waste-page admin-waste-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / FORM 3</div><h1>Daily waste records<span className="title-period">.</span></h1><p>Measured generation entries reported by clients. Values remain separate from Form 2 estimates.</p></div><span className="record-label">LATEST 50 RECORDS</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}
    {error && <Flash flash={{ type: 'error', text: error }}/>}
    <section className="pickup-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">COLLECTION OPERATIONS</span><h2>Pickup requests</h2><p>Requests are tied to measured source records. Assign an active driver, vehicle and time.</p></div><span className="status-pill status-active">{pickups.length} {pickups.length === 1 ? 'request' : 'requests'}</span></div>
      {pickupError && <><Flash flash={{ type: 'error', text: pickupError }}/><p className="pickup-driver-note">Pickup scheduling is temporarily unavailable. Confirm migrations 005–008 are applied to the same database the server uses, then refresh this page.</p></>}
      {loading ? <div className="waste-empty">Loading pickup queue…</div> : pickups.length ? <div className="pickup-admin-list">{pickups.map((pickup) => <article className="pickup-admin-card" key={pickup.id}><div className="pickup-admin-heading"><div><span className="eyebrow">PICKUP #{pickup.id} · {pickup.clientName}</span><h3>{pickup.allocations.reduce((sum, row) => sum + Number(row.requestedWeightKg), 0).toLocaleString('en-IN',{maximumFractionDigits:3})} kg requested</h3></div><span className={`status-pill ${pickup.status === 'assigned' || pickup.status === 'completed' ? 'status-active' : ''}`}>{pickup.status.replaceAll('_', ' ')}</span></div><div className="pickup-source-chips">{pickup.allocations.map((row) => <span key={row.dailyLogId}>{row.categoryName} · {Number(row.requestedWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</span>)}</div>{pickup.status === 'requested' ? <form className="pickup-assignment-form" onSubmit={(event) => assignPickup(event, pickup)}><label className="profile-field"><span>Delivery staff <b>*</b><small>{drivers.length} active account{drivers.length === 1 ? '' : 's'}</small></span><select required value={assignments[pickup.id]?.driverUserId || ''} onChange={(event) => setAssignments((current) => ({ ...current, [pickup.id]: { ...current[pickup.id], driverUserId: event.target.value } }))}><option value="">Choose delivery staff</option>{drivers.map((driver) => <option value={driver.id} key={driver.id}>{driver.name} � {driver.email}</option>)}</select></label><label className="profile-field"><span>Vehicle number <b>*</b></span><input required minLength="2" maxLength="32" value={assignments[pickup.id]?.vehicleNumber || ''} onChange={(event) => setAssignments((current) => ({ ...current, [pickup.id]: { ...current[pickup.id], vehicleNumber: event.target.value } }))}/></label><label className="profile-field"><span>Scheduled time <b>*</b></span><input required type="datetime-local" value={assignments[pickup.id]?.scheduledAt || ''} onChange={(event) => setAssignments((current) => ({ ...current, [pickup.id]: { ...current[pickup.id], scheduledAt: event.target.value } }))}/></label><button className="button button-green" disabled={busyPickupId === pickup.id || !drivers.length}>{busyPickupId === pickup.id ? 'Assigning…' : 'Assign pickup'} <Icon name="check" size={14}/></button></form> : <div className="pickup-assigned-summary"><b>{pickup.driverName || 'Driver assigned'}</b><span>{pickup.vehicleNumber || 'Vehicle pending'} · {pickup.scheduledAt ? new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(pickup.scheduledAt)) : 'Schedule pending'}</span></div>}{pickup.submission && <><div className="pickup-submission-review"><b>Driver report · {Number(pickup.submission.actualWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</b><span>Location check: {pickup.submission.gpsCheck.replaceAll('_', ' ')} · ±{Number(pickup.submission.gpsAccuracyM).toFixed(0)} m</span><span>Photo: {pickup.photoUploaded ? <a className="pickup-photo-link" href={"/api/v1/pickup-evidence/" + pickup.id + "/photo"} target="_blank" rel="noreferrer">Open private photo</a> : pickup.submission.photoStatus.replaceAll('_', ' ')} · Client confirmation: {pickup.submission.clientConfirmationStatus}</span>{pickup.submission.clientConfirmationRemarks && <small>Client follow-up: {pickup.submission.clientConfirmationRemarks}</small>}{pickup.submission.notes && <small>Driver note: {pickup.submission.notes}</small>}{pickup.submission.reviewRemarks && <small>Review note: {pickup.submission.reviewRemarks}</small>}</div>{['driver_picked','exception'].includes(pickup.status) && <form className="pickup-review-form" onSubmit={(event) => reviewPickup(event, pickup, 'reviewed')}><label className="profile-field"><span>Review note <small>Required when flagging an exception</small></span><textarea rows="2" maxLength="1000" value={assignments[pickup.id]?.reviewRemarks || ''} onChange={(event) => setAssignments((current) => ({ ...current, [pickup.id]: { ...current[pickup.id], reviewRemarks: event.target.value } }))}/></label><div><button className="button button-green" disabled={busyPickupId === pickup.id || pickup.submission.gpsCheck !== 'inside'}>{busyPickupId === pickup.id ? 'Saving review…' : 'Review evidence and reopen confirmation'}</button><button type="button" className="button button-outline" disabled={busyPickupId === pickup.id} onClick={(event) => reviewPickup(event, pickup, 'exception')}>Flag exception</button></div><small>Accepting an exact-weight, in-geofence report sends it to the client for receipt confirmation. A dispute returns it here for follow-up.</small></form>}</>}</article>)}</div> : <div className="waste-empty"><b>No pickup requests to schedule</b><span>Client requests will appear here when they allocate measured Form 3 records.</span></div>}
      {!loading && pickups.some((pickup) => pickup.status === 'requested') && !drivers.length && <div className="pickup-driver-note">No active delivery staff are available for assignment. <Link to="/admin/drivers">Create or activate a driver account →</Link></div>}
    </section>
    <div className="waste-toolbar measured-record-heading"><div><span className="eyebrow">MEASURED GENERATION</span><h2>Latest client records</h2><p>Read-only operational records submitted against approved waste streams.</p></div><span className="status-pill status-active">{logs.length} {logs.length === 1 ? 'record' : 'records'}</span></div>
    {loading ? <div className="waste-empty">Loading daily records…</div> : logs.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>DATE</th><th>CLIENT</th><th>WASTE STREAM</th><th>MEASURED</th><th>MOISTURE</th><th>NOTES</th></tr></thead><tbody>{logs.map((item) => <tr key={item.id}><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(`${String(item.measured_on).slice(0,10)}T00:00:00+05:30`))}</td><td><b>{item.client_name}</b><small className="table-subline">{item.email}</small></td><td>{item.category_name}</td><td>{Number(item.measuredWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</td><td>{item.moisturePercent == null ? '—' : `${item.moisturePercent}%`}</td><td>{item.notes || '—'}</td></tr>)}</tbody></table></div> : <div className="waste-empty waste-empty-full"><b>No daily records submitted</b><span>Client Form 3 measurements will appear here after an approved waste stream is used.</span></div>}
  </section>;
}

function DriverPickupCard({ pickup, onSubmitted }) {
  const [consent, setConsent] = useState(false);
  const [location, setLocation] = useState(null);
  const [weights, setWeights] = useState(() => Object.fromEntries(pickup.allocations.map((row) => [row.dailyLogId, ''])));
  const [moisture, setMoisture] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoUploaded, setPhotoUploaded] = useState(Boolean(pickup.photoUploaded));
  const [error, setError] = useState('');
  async function captureLocation() {
    setError('');
    if (!consent) { setError('Confirm that you agree to share this one-time pickup location.'); return; }
    if (!navigator.geolocation) { setError('Location is unavailable in this browser. Use an HTTPS site on a location-enabled device.'); return; }
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => setLocation({ gpsLat: coords.latitude, gpsLng: coords.longitude, gpsAccuracyM: coords.accuracy, gpsCapturedAt: new Date(timestamp).toISOString() }),
      (caught) => setError(caught.code === 1 ? 'Location permission was denied. You can allow it in the browser settings and retry.' : 'A fresh location could not be captured. Check device location and retry.'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  }
  async function uploadPhoto() {
    setError('');
    if (!photoFile) { setError('Choose a photo from this device first.'); return; }
    if (photoFile.size > 5 * 1024 * 1024) { setError('The photo must be 5 MB or smaller.'); return; }
    setUploadingPhoto(true);
    try {
      await apiUpload(`/api/v1/driver/pickups/${pickup.id}/photo`, photoFile);
      setPhotoUploaded(true); setPhotoFile(null);
    } catch (caught) { setError(caught.message); }
    finally { setUploadingPhoto(false); }
  }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    if (!consent || !location) { setBusy(false); setError('Share a fresh location after giving consent before submitting.'); return; }
    if (!photoUploaded) { setBusy(false); setError('Upload the pickup photo before submitting.'); return; }
    try {
      const response = await apiMutate(`/api/v1/driver/pickups/${pickup.id}/submit`, 'POST', {
        allocations: pickup.allocations.map((row) => ({ dailyLogId: row.dailyLogId, collectedWeightKg: Number(weights[row.dailyLogId] || 0) })),
        moisturePercent: moisture === '' ? null : Number(moisture), vendorName, ...location, notes,
      });
      onSubmitted(response.message);
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  return <article className="pickup-admin-card driver-pickup-card" key={pickup.id}>
    <div className="pickup-admin-heading"><div><span className="eyebrow">PICKUP #{pickup.id} · {pickup.clientName}</span><h3>{pickup.vehicleNumber}</h3></div><span className={`status-pill ${pickup.status === 'assigned' ? 'status-active' : ''}`}>{pickup.status.replaceAll('_', ' ')}</span></div>
    <p className="driver-schedule-line">{pickup.scheduledAt ? new Intl.DateTimeFormat('en-IN',{dateStyle:'full',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(pickup.scheduledAt)) : 'Schedule pending'} · India / IST</p>
    <div className="pickup-source-chips">{pickup.allocations.map((row) => <span key={row.dailyLogId}>{row.categoryName} · {Number(row.requestedWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg requested</span>)}</div>
    {pickup.submitted ? <p className="driver-next-step">Collection details were submitted. Photo evidence is not configured and client confirmation remains pending; an administrator must review before the workflow can close.</p> : <form className="driver-submission-form" onSubmit={submit}>
      <div className="driver-measured-rows">{pickup.allocations.map((row) => <label className="profile-field" key={row.dailyLogId}><span>{row.categoryName} · source #{row.dailyLogId} <small>{Number(row.requestedWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg requested</small></span><div className="unit-input"><input required type="number" min="0" max="1000000000" step="0.001" value={weights[row.dailyLogId]} onChange={(event) => setWeights((current) => ({ ...current, [row.dailyLogId]: event.target.value }))} placeholder="Actual collected weight" disabled={busy}/><i>kg</i></div></label>)}</div>
      <div className="profile-fields driver-evidence-fields"><label className="profile-field"><span>Moisture content <small>Optional</small></span><div className="unit-input"><input type="number" min="0" max="100" step="0.01" value={moisture} onChange={(event) => setMoisture(event.target.value)} placeholder="0–100" disabled={busy}/><i>%</i></div></label><label className="profile-field"><span>Vendor / collection agency <small>Optional</small></span><input maxLength="190" value={vendorName} onChange={(event) => setVendorName(event.target.value)} disabled={busy}/></label><label className="profile-field profile-span"><span>Driver notes <small>Optional</small></span><textarea rows="2" maxLength="1000" value={notes} onChange={(event) => setNotes(event.target.value)} disabled={busy}/></label></div>
      <label className="driver-location-consent"><input type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); if (!event.target.checked) setLocation(null); }} disabled={busy}/><span>I agree to share my current location once for this pickup submission. This page does not track me in the background.</span></label>
      <div className="driver-location-actions"><button type="button" className="button button-outline" onClick={captureLocation} disabled={busy || !consent}>{location ? 'Refresh one-time location' : 'Share current location'}</button><span>{location ? `Location captured · ±${Math.round(location.gpsAccuracyM)} m accuracy` : 'Location is required for submission'}</span></div>
      {error && <Flash flash={{ type: 'error', text: error }}/>}
      <div className="driver-photo-upload"><label className="profile-field"><span>Pickup photo <b>*</b><small>JPEG, PNG or WebP · up to 5 MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => setPhotoFile(event.target.files?.[0] || null)} disabled={busy || uploadingPhoto || photoUploaded}/></label>{photoUploaded ? <div className="driver-upload-status"><span>Private photo attached</span><a href={`/api/v1/pickup-evidence/${pickup.id}/photo`} target="_blank" rel="noreferrer">Open photo</a></div> : <button type="button" className="button button-outline" onClick={uploadPhoto} disabled={busy || uploadingPhoto || !photoFile}>{uploadingPhoto ? 'Uploading securely…' : 'Upload private photo'}</button>}</div>
      <div className="driver-evidence-notice">Recipient OTP delivery is not configured. This record will remain unconfirmed and cannot close until client confirmation is available.</div>
      <button className="button button-green" disabled={busy || !location || !photoUploaded}>{busy ? 'Saving collection…' : 'Submit collection details'} <Icon name="check" size={14}/></button>
    </form>}
  </article>;
}

function DriverPickupsPage() {
  const [pickups, setPickups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  async function load() {
    setError('');
    try { const response = await apiGet('/api/v1/driver/pickups'); setPickups(response.data.pickups || []); }
    catch (caught) { setError(caught.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  return <section className="waste-page driver-pickups-page">
    <div className="page-title-row"><div><div className="eyebrow">DRIVER WORKSPACE / FORM 3</div><h1>My pickup assignments<span className="title-period">.</span></h1><p>Collection work assigned to your account. Only your active assignments are shown here.</p></div><button className="button button-outline" onClick={load} disabled={loading}>Refresh assignments</button></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{ type: 'error', text: error }}/>}
    {loading ? <div className="waste-empty">Loading your assignments…</div> : pickups.length ? <div className="driver-pickup-list">{pickups.map((pickup) => <DriverPickupCard key={pickup.id} pickup={pickup} onSubmitted={async (message) => { setFlash({ type: 'success', text: message }); await load(); }}/>)}</div> : <div className="waste-empty waste-empty-full"><b>No active assignments</b><span>New work will appear here after an administrator assigns a pickup to your account.</span></div>}
  </section>;
}

const blankProfile = () => ({ companyName: '', address: '', geofence: { minLat: null, minLng: null, maxLat: null, maxLng: null }, contacts: Array.from({ length: 3 }, () => ({ name: '', designation: '', mobile: '', email: '' })), productsManufactured: '', productionCapacity: null, productionCapacityUnit: 'tonnes/year', cpcbPortalId: '', manpower: null, otherDetails: '', customFields: {}, reason: '', version: null });

function ClientProfilePage() {
  const [profile, setProfile] = useState(blankProfile);
  const [profileStatus, setProfileStatus] = useState('not_started');
  const [reviewMessage, setReviewMessage] = useState('');
  const [pending, setPending] = useState(null);
  const [lastReview, setLastReview] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  async function load() {
    setError('');
    try {
      const response = await apiGet('/api/v1/clients/me/profile');
      if (response.data.profile) {
        const p = response.data.profile;
        const rejected = response.data.lastReview?.status === 'rejected' ? response.data.lastReview.proposed_profile : null;
        const source = rejected || p;
        setProfile({ ...blankProfile(), companyName: source.companyName ?? p.companyName, address: source.address ?? p.address, geofence: source.geofence || p.geofence, contacts: (source.contacts || p.contacts).map(({ mobileVerified, emailVerified, mobile_verified_at, email_verified_at, ...contact }) => contact), productsManufactured: source.productsManufactured ?? p.productsManufactured, productionCapacity: source.productionCapacity ?? p.productionCapacity, productionCapacityUnit: source.productionCapacityUnit ?? p.productionCapacityUnit, cpcbPortalId: source.cpcbPortalId ?? p.cpcbPortalId, manpower: source.manpower ?? p.manpower, otherDetails: source.otherDetails ?? p.otherDetails, customFields: source.customFields || p.customFields, version: p.version });
        setProfileStatus(p.onboardingStatus); setReviewMessage(p.reviewRemarks || '');
      } else { setProfile(blankProfile()); setProfileStatus('not_started'); setReviewMessage(''); }
      setPending(response.data.pendingRequest);
      setLastReview(response.data.lastReview);
    } catch (caught) { setError(caught.message); }
    finally { setLoaded(true); }
  }
  useEffect(() => { load(); }, []);
  function setField(key, value) { setProfile((current) => ({ ...current, [key]: value })); }
  function setGeo(key, raw) { setProfile((current) => ({ ...current, geofence: { ...current.geofence, [key]: raw === '' ? null : Number(raw) } })); }
  function setContact(index, key, value) { setProfile((current) => ({ ...current, contacts: current.contacts.map((contact, i) => i === index ? { ...contact, [key]: value } : contact) })); }
  async function save(intent) {
    setError(''); setFlash(null); setBusy(true);
    try {
      const response = await apiMutate('/api/v1/clients/me/profile', 'PUT', { ...profile, intent });
      setFlash({ type: 'success', text: response.message });
      await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  if (!loaded) return <div className="page-loading"><span className="spinner spinner-dark"/> Loading company profile…</div>;
  const status = profileStatus;
  return <section className="profile-page">
    <div className="page-title-row"><div><div className="eyebrow">CLIENT ONBOARDING / FORM 1</div><h1>Company profile<span className="title-period">.</span></h1><p>Tell your organization’s reviewers about your facility and primary contacts.</p></div><span className={`status-pill status-${status === 'approved' ? 'active' : status === 'pending_review' ? 'pending' : 'disabled'}`}><i/>{status.replaceAll('_', ' ')}</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}{error && <Flash flash={{ type: 'error', text: error }}/>}
    {pending && <div className="profile-notice"><b>In review</b><span>Your {pending.request_type === 'initial' ? 'initial profile' : 'requested changes'} was sent for review on {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(pending.created_at))}. You can continue once a reviewer responds.</span></div>}
    {lastReview?.status === 'rejected' && !pending && <div className="profile-notice profile-returned"><b>Reviewer response</b><span>{lastReview.review_remarks || reviewMessage || 'Please review and resubmit your company details.'}</span></div>}
    <form className="profile-form" onSubmit={(event) => { event.preventDefault(); save(status === 'not_started' || status === 'draft' ? 'submit' : 'submit'); }}>
      <section className="profile-section"><div className="profile-section-head"><span>01</span><div><h2>Company and facility</h2><p>Registered organization and operating location</p></div></div><div className="profile-fields">
        <label className="profile-field"><span>Company name <b>*</b></span><input value={profile.companyName} onChange={(e) => setField('companyName', e.target.value)} maxLength={190} required disabled={Boolean(pending)}/></label>
        <label className="profile-field profile-span"><span>Facility address <b>*</b></span><textarea value={profile.address} onChange={(e) => setField('address', e.target.value)} rows="3" maxLength={5000} required disabled={Boolean(pending)}/></label>
        <div className="profile-span"><div className="profile-label">Facility geofence <small>Optional bounds; leave all four blank if not configured.</small></div><div className="profile-fields geo-fields">{[['minLat','South latitude'],['minLng','West longitude'],['maxLat','North latitude'],['maxLng','East longitude']].map(([key,label])=><label className="profile-field" key={key}><span>{label}</span><input type="number" step="any" value={profile.geofence[key] ?? ''} onChange={(e)=>setGeo(key,e.target.value)} disabled={Boolean(pending)}/></label>)}</div></div>
      </div></section>
      <section className="profile-section"><div className="profile-section-head"><span>02</span><div><h2>Authorized contacts</h2><p>Three contact records; verification is tracked separately and is never assumed.</p></div></div>{profile.contacts.map((contact,index)=><div className="contact-block" key={index}><div className="contact-block-title"><b>Contact 0{index+1}</b><span>{index===0?'Primary contact':'Additional contact'}</span></div><div className="profile-fields"><label className="profile-field"><span>Name {index===0&&<b>*</b>}</span><input value={contact.name} onChange={(e)=>setContact(index,'name',e.target.value)} maxLength={120} required={index===0} disabled={Boolean(pending)}/></label><label className="profile-field"><span>Designation</span><input value={contact.designation} onChange={(e)=>setContact(index,'designation',e.target.value)} maxLength={120} disabled={Boolean(pending)}/></label><label className="profile-field"><span>Mobile {index===0&&<b>*</b>}</span><input type="tel" value={contact.mobile} onChange={(e)=>setContact(index,'mobile',e.target.value)} maxLength={32} required={index===0} disabled={Boolean(pending)}/></label><label className="profile-field"><span>Email</span><input type="email" value={contact.email} onChange={(e)=>setContact(index,'email',e.target.value)} maxLength={190} disabled={Boolean(pending)}/></label></div></div>)}</section>
      <section className="profile-section"><div className="profile-section-head"><span>03</span><div><h2>Production information</h2><p>Capacity and activity details provided by your organization</p></div></div><div className="profile-fields">
        <label className="profile-field profile-span"><span>Products manufactured <b>*</b></span><textarea value={profile.productsManufactured} onChange={(e)=>setField('productsManufactured',e.target.value)} rows="3" maxLength={5000} required disabled={Boolean(pending)}/></label>
        <label className="profile-field"><span>Production capacity per CTO <b>*</b></span><input type="number" min="0" step="0.001" value={profile.productionCapacity ?? ''} onChange={(e)=>setField('productionCapacity',e.target.value===''?null:Number(e.target.value))} required disabled={Boolean(pending)}/></label>
        <label className="profile-field"><span>Capacity unit <b>*</b></span><select value={profile.productionCapacityUnit} onChange={(e)=>setField('productionCapacityUnit',e.target.value)} disabled={Boolean(pending)}><option value="tonnes/year">tonnes / year</option><option value="tonnes/month">tonnes / month</option><option value="kg/day">kg / day</option><option value="other">Other (describe in details)</option></select></label>
        <label className="profile-field"><span>CPCB portal ID <b>*</b></span><input value={profile.cpcbPortalId} onChange={(e)=>setField('cpcbPortalId',e.target.value)} maxLength={190} required disabled={Boolean(pending)}/></label>
        <label className="profile-field"><span>Manpower <b>*</b></span><input type="number" min="0" step="1" value={profile.manpower ?? ''} onChange={(e)=>setField('manpower',e.target.value===''?null:Number(e.target.value))} required disabled={Boolean(pending)}/></label>
        <label className="profile-field profile-span"><span>Other details</span><textarea value={profile.otherDetails} onChange={(e)=>setField('otherDetails',e.target.value)} rows="3" maxLength={10000} disabled={Boolean(pending)}/></label>
      </div></section>
      {status !== 'not_started' && status !== 'draft' && !pending && <label className="profile-field profile-reason"><span>Reason for profile changes <b>*</b></span><textarea value={profile.reason} onChange={(e)=>setField('reason',e.target.value)} rows="2" maxLength={1000} required disabled={Boolean(pending)}/></label>}
      {!pending && <div className="profile-actions"><span><Icon name="lock" size={15}/> All profile edits after initial submission require administrator review.</span><div>{(status === 'not_started' || status === 'draft') && <button type="button" className="button button-outline" disabled={busy} onClick={()=>save('draft')}>Save draft</button>}<button className="button button-green" disabled={busy}>{busy ? 'Saving…' : status === 'not_started' || status === 'draft' ? 'Submit for review' : 'Request profile changes'} <Icon name="arrow" size={16}/></button></div></div>}
    </form>
  </section>;
}

const blankWasteDisclosure = (categoryId = null) => ({
  categoryId, estimatedGenerationKgDay: null, disposalMode: '', agencyName: '', ukpcbAuthorizationNumber: '', cpcbAuthorizationNumber: '',
  authorizationDocumentReference: '', disposalFrequency: null, customIntervalDays: null, weightThresholdKg: null,
  agencySelection: null, biddingFrequency: '', customFields: {}, reason: '', version: null,
});

const disclosureStatusLabel = { draft: 'Draft', pending_review: 'In review', approved: 'Approved', changes_requested: 'Changes requested', disabled: 'Archived' };

function ClientWasteDisclosuresPage() {
  const [payload, setPayload] = useState(null);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(blankWasteDisclosure());
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  async function load() {
    setError('');
    try { const response = await apiGet('/api/v1/clients/me/waste-disclosures'); setPayload(response.data); }
    catch (caught) { setError(caught.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  const categories = payload?.categories || [];
  const fields = payload?.fields || [];
  const disclosures = payload?.disclosures || [];
  function openNew(categoryId = null) { setSelected('new'); setForm(blankWasteDisclosure(categoryId)); setError(''); setFlash(null); }
  function openDisclosure(item) {
    const rejected = item.latestRequest?.requestStatus === 'rejected' ? item.latestRequest.proposedSnapshot : null;
    setSelected(item.id);
    setForm({ ...blankWasteDisclosure(item.categoryId), ...(rejected || item), categoryId: item.categoryId, reason: '', version: item.version });
    setError(''); setFlash(null);
  }
  function closeEditor() { setSelected(null); setError(''); setFlash(null); }
  function setValue(key, value) { setForm((current) => ({ ...current, [key]: value })); }
  function setCustom(key, value) { setForm((current) => ({ ...current, customFields: { ...current.customFields, [key]: value } })); }
  async function save(intent) {
    setBusy(true); setError(''); setFlash(null);
    try {
      const path = selected === 'new' ? '/api/v1/clients/me/waste-disclosures' : `/api/v1/clients/me/waste-disclosures/${selected}`;
      const response = await apiMutate(path, selected === 'new' ? 'POST' : 'PUT', { ...form, intent });
      setFlash({ type: 'success', text: response.message });
      setSelected(null); await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  const activeDisclosure = disclosures.find((item) => item.id === selected);
  const locked = Boolean(activeDisclosure?.latestRequest?.requestStatus === 'pending');
  const changeReview = Boolean(activeDisclosure && !['draft','pending_review','disabled'].includes(activeDisclosure.status));
  return <section className="waste-page">
    <div className="page-title-row"><div><div className="eyebrow">CLIENT OPERATIONS / FORM 2</div><h1>Waste disclosures<span className="title-period">.</span></h1><p>Record each waste stream separately. Estimated generation is not a measured pickup weight.</p></div><span className="record-label">{disclosures.length} {disclosures.length === 1 ? 'STREAM' : 'STREAMS'} RECORDED</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}{error && !selected && <Flash flash={{ type: 'error', text: error }}/>}
    {selected === null && <>
      <div className="waste-toolbar"><div><span className="eyebrow">FORM 2 / WASTE STREAM REGISTER</span><h2>Declared waste streams</h2><p>Submit new categories or request reviewed changes to an approved disclosure.</p></div><button className="button button-dark" onClick={() => openNew(categories[0]?.id ?? null)} disabled={!categories.length}>Add waste stream <Icon name="arrow" size={16}/></button></div>
      {loading ? <div className="waste-empty">Loading waste disclosures…</div> : disclosures.length ? <div className="waste-table-wrap"><table className="client-table waste-table"><thead><tr><th>WASTE CATEGORY</th><th>ESTIMATED GENERATION</th><th>DISPOSAL ROUTE</th><th>STATUS</th><th></th></tr></thead><tbody>{disclosures.map((item) => <tr key={item.id}><td><b>{item.categoryName}</b><small className="table-subline">Updated {new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(item.updatedAt))}</small></td><td>{item.estimatedGenerationKgDay == null ? '—' : `${item.estimatedGenerationKgDay.toLocaleString('en-IN')} kg/day`}</td><td>{item.disposalMode || 'Not completed'}</td><td><span className={`status-pill status-${item.status === 'approved' ? 'active' : item.status === 'pending_review' ? 'pending' : 'disabled'}`}><i/>{disclosureStatusLabel[item.status] || item.status}</span></td><td><button className="text-button" onClick={() => openDisclosure(item)}>{item.status === 'draft' || item.status === 'changes_requested' ? 'Continue' : 'View details'} <Icon name="arrow" size={14}/></button></td></tr>)}</tbody></table></div> : <div className="waste-empty waste-empty-full"><b>No waste streams recorded</b><span>Add a stream to begin Form 2 disclosure. Each category has its own quantity, disposal frequency, and threshold.</span><button className="button button-outline" onClick={() => openNew(categories[0]?.id ?? null)} disabled={!categories.length}>Add first waste stream</button></div>}
      {payload?.disclosures?.some((item) => item.status === 'approved') && <div className="waste-note"><Icon name="lock" size={15}/><span>Edits to approved disclosures are submitted to an administrator. Thresholds are stored per category and will be evaluated when daily generation and collection records are available.</span></div>}
    </>}
    {selected !== null && <form className="waste-editor" onSubmit={(event) => { event.preventDefault(); save(changeReview ? 'submit' : 'submit'); }}>
      <div className="waste-editor-head"><div><button type="button" className="back-link" onClick={closeEditor}><Icon name="back" size={15}/> Back to waste streams</button><div className="eyebrow">FORM 2 / {selected === 'new' ? 'NEW DISCLOSURE' : `STREAM #${String(selected).padStart(5,'0')}`}</div><h2>{selected === 'new' ? 'Add a waste stream' : 'Waste stream details'}</h2><p>One disclosure per category keeps agency, frequency and threshold records distinct.</p></div>{activeDisclosure && <span className={`status-pill status-${activeDisclosure.status === 'approved' ? 'active' : activeDisclosure.status === 'pending_review' ? 'pending' : 'disabled'}`}><i/>{disclosureStatusLabel[activeDisclosure.status]}</span>}</div>
      {error && <Flash flash={{ type: 'error', text: error }}/>}
      {activeDisclosure?.latestRequest?.requestStatus === 'pending' && <div className="profile-notice"><b>In review</b><span>This disclosure request is waiting for an administrator decision. It is locked until review is complete.</span></div>}
      {activeDisclosure?.latestRequest?.requestStatus === 'rejected' && <div className="profile-notice profile-returned"><b>Reviewer remarks</b><span>{activeDisclosure.latestRequest.reviewRemarks || 'Please review the requested changes and submit again.'}</span></div>}
      <section className="waste-form-section"><div className="waste-section-title"><span>01</span><div><h3>Waste stream and generation</h3><p>Report an estimate in kilograms per day.</p></div></div><div className="waste-fields">
        <label className="profile-field"><span>Waste category <b>*</b></span><select value={form.categoryId ?? ''} required onChange={(e)=>setValue('categoryId',Number(e.target.value))} disabled={selected !== 'new'}><option value="" disabled>Select a category</option>{categories.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="profile-field"><span>Estimated generation <b>*</b></span><div className="unit-input"><input type="number" min="0" max="1000000000" step="0.001" value={form.estimatedGenerationKgDay ?? ''} onChange={(e)=>setValue('estimatedGenerationKgDay',e.target.value===''?null:Number(e.target.value))} disabled={locked}/><span>kg / day</span></div></label>
        <label className="profile-field"><span>Present disposal mode <b>*</b></span><select value={form.disposalMode} onChange={(e)=>setValue('disposalMode',e.target.value)} disabled={locked}><option value="">Select disposal mode</option>{['Recycle','Reuse','Co-processing','Composting','Authorized treatment','Landfill','Other'].map((value)=><option key={value} value={value}>{value}</option>)}</select></label>
      </div></section>
      <section className="waste-form-section"><div className="waste-section-title"><span>02</span><div><h3>Agency and authorization</h3><p>Record the agency and authorization references supplied by your organization.</p></div></div><div className="waste-fields">
        <label className="profile-field"><span>Agency selection method <b>*</b></span><select value={form.agencySelection || ''} onChange={(e)=>setValue('agencySelection',e.target.value||null)} disabled={locked}><option value="">Select method</option><option value="bid">Bid</option><option value="direct">Direct</option><option value="other">Other / not applicable</option></select></label>
        <label className="profile-field"><span>Agency name</span><input value={form.agencyName} onChange={(e)=>setValue('agencyName',e.target.value)} maxLength={190} disabled={locked}/></label>
        <label className="profile-field"><span>UKPCB authorization number</span><input value={form.ukpcbAuthorizationNumber} onChange={(e)=>setValue('ukpcbAuthorizationNumber',e.target.value)} maxLength={190} disabled={locked}/></label>
        <label className="profile-field"><span>CPCB authorization number</span><input value={form.cpcbAuthorizationNumber} onChange={(e)=>setValue('cpcbAuthorizationNumber',e.target.value)} maxLength={190} disabled={locked}/></label>
        <label className="profile-field"><span>Authorization document reference</span><input value={form.authorizationDocumentReference} onChange={(e)=>setValue('authorizationDocumentReference',e.target.value)} maxLength={255} disabled={locked}/></label>
        <label className="profile-field"><span>Bidding frequency</span><input value={form.biddingFrequency} onChange={(e)=>setValue('biddingFrequency',e.target.value)} maxLength={120} placeholder="If applicable" disabled={locked}/></label>
      </div><p className="waste-field-note">Enter identifiers exactly as recorded in your source documents. Supporting approvals can also be submitted in the organization’s Form 4 statutory document register.</p></section>
      <section className="waste-form-section"><div className="waste-section-title"><span>03</span><div><h3>Collection planning</h3><p>Set a category-specific frequency and collection trigger.</p></div></div><div className="waste-fields">
        <label className="profile-field"><span>Disposal frequency <b>*</b></span><select value={form.disposalFrequency || ''} onChange={(e)=>setValue('disposalFrequency',e.target.value||null)} disabled={locked}><option value="">Select frequency</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="half_yearly">Half-yearly</option><option value="yearly">Yearly</option><option value="custom_days">Custom interval</option></select></label>
        {form.disposalFrequency === 'custom_days' && <label className="profile-field"><span>Custom interval <b>*</b></span><div className="unit-input"><input type="number" min="1" max="365" step="1" value={form.customIntervalDays ?? ''} onChange={(e)=>setValue('customIntervalDays',e.target.value===''?null:Number(e.target.value))} disabled={locked}/><span>days</span></div></label>}
        <label className="profile-field"><span>Weight threshold</span><div className="unit-input"><input type="number" min="0" max="1000000000" step="0.001" value={form.weightThresholdKg ?? ''} onChange={(e)=>setValue('weightThresholdKg',e.target.value===''?null:Number(e.target.value))} disabled={locked}/><span>kg</span></div></label>
      </div><p className="waste-field-note">Thresholds apply independently to this category; reminder evaluation starts when measured generation and pickup records are available.</p></section>
      {fields.length > 0 && <section className="waste-form-section"><div className="waste-section-title"><span>04</span><div><h3>Additional organization fields</h3><p>Configured by your administrator for this form.</p></div></div><div className="waste-fields">{fields.map((field)=><label className="profile-field" key={field.key}><span>{field.label}{field.required&&<b> *</b>}</span>{field.type==='textarea'?<textarea rows="3" value={form.customFields[field.key]??''} onChange={(e)=>setCustom(field.key,e.target.value)} disabled={locked}/>:field.type==='select'?<select value={form.customFields[field.key]??''} onChange={(e)=>setCustom(field.key,e.target.value)} disabled={locked}><option value="">Choose an option</option>{field.options.map((opt)=><option key={opt} value={opt}>{opt}</option>)}</select>:<input type={field.type==='date'?'date':field.type==='number'?'number':'text'} value={form.customFields[field.key]??''} onChange={(e)=>setCustom(field.key,field.type==='number'?(e.target.value===''?'':Number(e.target.value)):e.target.value)} disabled={locked}/>}</label>)}</div></section>}
      {changeReview && !locked && <label className="profile-field waste-reason"><span>Reason for disclosure changes <b>*</b></span><textarea value={form.reason} onChange={(e)=>setValue('reason',e.target.value)} rows="2" maxLength={1000} required/></label>}
      {!locked && <div className="waste-form-actions"><span>Submission creates a review record; existing approved values remain active until an admin approves changes.</span><div>{(selected==='new'||activeDisclosure?.status==='draft')&&<button type="button" className="button button-outline" disabled={busy} onClick={()=>save('draft')}>Save draft</button>}<button className="button button-green" disabled={busy}>{busy?'Saving…':changeReview?'Request reviewed changes':'Submit for review'} <Icon name="arrow" size={16}/></button></div></div>}
    </form>}
  </section>;
}

function AdminWasteReviewsPage() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  const [remarks, setRemarks] = useState({});
  async function load() {
    setError('');
    try { const response = await apiGet('/api/v1/admin/waste/disclosure-requests'); setRequests(response.data.requests || []); }
    catch (caught) { setError(caught.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function review(id, decision) {
    setBusyId(id); setFlash(null); setError('');
    try {
      const response = await apiMutate(`/api/v1/admin/waste/disclosure-requests/${id}/review`, 'PATCH', { decision, remarks: remarks[id] || '' });
      setFlash({ type: 'success', text: response.message });
      setRequests((items) => items.filter((item) => item.requestId !== id));
    } catch (caught) { setError(caught.message); }
    finally { setBusyId(null); }
  }
  return <section className="waste-page admin-waste-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / FORM 2</div><h1>Waste reviews<span className="title-period">.</span></h1><p>Compare each proposed waste record with its client and category before deciding.</p></div><span className="record-label">{requests.length} REQUESTS IN QUEUE</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}{error && <Flash flash={{ type: 'error', text: error }}/>}
    {loading ? <div className="waste-empty">Loading review queue…</div> : requests.length ? <div className="admin-waste-list">{requests.map((item) => <article className="admin-waste-card" key={item.requestId}>
      <header><div><span className="eyebrow">{item.request_type === 'initial' ? 'INITIAL SUBMISSION' : 'CHANGE REQUEST'} · #{String(item.requestId).padStart(5,'0')}</span><h2>{item.category_name}</h2><p>{item.client_name} · {item.email}</p></div><span className="status-pill status-pending"><i/>Awaiting review</span></header>
      <dl className="waste-review-grid"><div><dt>Estimated generation</dt><dd>{item.proposed.estimatedGenerationKgDay ?? '—'} kg/day</dd></div><div><dt>Disposal mode</dt><dd>{item.proposed.disposalMode || '—'}</dd></div><div><dt>Agency</dt><dd>{item.proposed.agencyName || '—'}</dd></div><div><dt>Collection frequency</dt><dd>{item.proposed.disposalFrequency?.replaceAll('_',' ') || '—'}{item.proposed.customIntervalDays ? ` · ${item.proposed.customIntervalDays} days` : ''}</dd></div><div><dt>Weight trigger</dt><dd>{item.proposed.weightThresholdKg ?? 'Not set'}{item.proposed.weightThresholdKg != null ? ' kg' : ''}</dd></div><div><dt>Agency selection</dt><dd>{item.proposed.agencySelection || '—'}</dd></div><div><dt>UKPCB authorization</dt><dd>{item.proposed.ukpcbAuthorizationNumber || '—'}</dd></div><div><dt>CPCB authorization</dt><dd>{item.proposed.cpcbAuthorizationNumber || '—'}</dd></div></dl>
      <div className="waste-request-reason"><b>Client reason</b><p>{item.reason || 'Initial waste stream submission.'}</p></div>
      <label className="profile-field"><span>Review remarks <small>Required when returning the request.</small></span><textarea rows="2" maxLength="1000" value={remarks[item.requestId] || ''} onChange={(event) => setRemarks((current) => ({ ...current, [item.requestId]: event.target.value }))}/></label>
      <footer><span>Submitted {new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(item.created_at))} IST</span><div><button className="button button-outline" disabled={busyId === item.requestId || !(remarks[item.requestId] || '').trim()} onClick={() => review(item.requestId,'rejected')}>Return with remarks</button><button className="button button-green" disabled={busyId === item.requestId} onClick={() => review(item.requestId,'approved')}>{busyId === item.requestId ? 'Saving…' : 'Approve disclosure'} <Icon name="check" size={15}/></button></div></footer>
    </article>)}</div> : <div className="waste-empty waste-empty-full"><b>Review queue is clear</b><span>No Form 2 disclosure requests are waiting for a decision.</span></div>}
  </section>;
}

function AdminWasteSettingsPage() {
  const [data, setData] = useState({ categories: [], fields: [] });
  const [category, setCategory] = useState({ code: '', name: '', description: '' });
  const [field, setField] = useState({ fieldKey: '', label: '', fieldType: 'text', required: false, optionsText: '' });
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  const [busy, setBusy] = useState(false);
  async function load() { try { const response = await apiGet('/api/v1/admin/waste/settings'); setData(response.data); } catch (caught) { setError(caught.message); } }
  useEffect(() => { load(); }, []);
  async function mutate(path, method, body, message) { setBusy(true); setError(''); setFlash(null); try { const response = await apiMutate(path,method,body); setFlash({type:'success',text:response.message || message}); await load(); } catch (caught) { setError(caught.message); } finally { setBusy(false); } }
  const options = field.optionsText.split('\n').map((item) => item.trim()).filter(Boolean);
  return <section className="waste-page admin-waste-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / CONFIGURATION</div><h1>Waste setup<span className="title-period">.</span></h1><p>Maintain the Form 2 category list and organization-specific fields.</p></div></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}{error && <Flash flash={{type:'error',text:error}}/>}
    <section className="waste-settings-section"><div className="waste-toolbar"><div><span className="eyebrow">WASTE TAXONOMY</span><h2>Categories</h2><p>Existing disclosures retain their category history when a category is archived.</p></div></div>
      <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>CODE</th><th>CATEGORY</th><th>DESCRIPTION</th><th>STATUS</th><th></th></tr></thead><tbody>{data.categories.map((item)=><tr key={item.id}><td>{item.category_code}</td><td><b>{item.name}</b></td><td>{item.description || '—'}</td><td>{item.enabled ? 'Enabled' : 'Archived'}</td><td><button className="text-button" disabled={busy} onClick={()=>mutate(`/api/v1/admin/waste/categories/${item.id}`,'PATCH',{enabled:!item.enabled})}>{item.enabled?'Archive':'Enable'}</button></td></tr>)}</tbody></table></div>
      <form className="waste-settings-form" onSubmit={(event)=>{event.preventDefault(); mutate('/api/v1/admin/waste/categories','POST',category); setCategory({code:'',name:'',description:''});}}><h3>Add a category</h3><div className="waste-fields"><label className="profile-field"><span>Code</span><input required value={category.code} onChange={(e)=>setCategory({...category,code:e.target.value})} placeholder="e_waste"/></label><label className="profile-field"><span>Name</span><input required value={category.name} onChange={(e)=>setCategory({...category,name:e.target.value})}/></label><label className="profile-field waste-span"><span>Description</span><input value={category.description} onChange={(e)=>setCategory({...category,description:e.target.value})}/></label></div><button className="button button-green" disabled={busy}>Add category</button></form>
    </section>
    <section className="waste-settings-section"><div className="waste-toolbar"><div><span className="eyebrow">FORM 2 / CUSTOM FIELDS</span><h2>Organization fields</h2><p>Field changes are versioned. Archived values remain on previously submitted records.</p></div></div>
      <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>FIELD</th><th>KEY / VERSION</th><th>TYPE</th><th>REQUIRED</th><th>STATUS</th><th></th></tr></thead><tbody>{data.fields.map((item)=><tr key={item.id}><td><b>{item.label}</b></td><td>{item.field_key} / v{item.schemaVersion}</td><td>{item.field_type}</td><td>{item.isRequired?'Yes':'No'}</td><td>{item.active?'Active':'Archived'}</td><td>{item.active&&<button className="text-button" disabled={busy} onClick={()=>mutate(`/api/v1/admin/waste/fields/${item.id}`,'PATCH',{active:false})}>Archive</button>}</td></tr>)}</tbody></table></div>
      <form className="waste-settings-form" onSubmit={(event)=>{event.preventDefault(); const body={fieldKey:field.fieldKey,label:field.label,fieldType:field.fieldType,required:field.required,options:field.fieldType==='select'?options:[]}; mutate('/api/v1/admin/waste/fields','POST',body); setField({fieldKey:'',label:'',fieldType:'text',required:false,optionsText:''});}}><h3>Add a Form 2 field</h3><div className="waste-fields"><label className="profile-field"><span>Key</span><input required value={field.fieldKey} onChange={(e)=>setField({...field,fieldKey:e.target.value})} placeholder="storage_location"/></label><label className="profile-field"><span>Label</span><input required value={field.label} onChange={(e)=>setField({...field,label:e.target.value})}/></label><label className="profile-field"><span>Type</span><select value={field.fieldType} onChange={(e)=>setField({...field,fieldType:e.target.value})}>{['text','number','date','select','textarea'].map((type)=><option key={type}>{type}</option>)}</select></label><label className="profile-field waste-checkbox"><span>Required</span><input type="checkbox" checked={field.required} onChange={(e)=>setField({...field,required:e.target.checked})}/></label>{field.fieldType==='select'&&<label className="profile-field waste-span"><span>Select options <small>One option per line; select fields need at least two.</small></span><textarea rows="3" value={field.optionsText} onChange={(e)=>setField({...field,optionsText:e.target.value})}/></label>}</div><button className="button button-green" disabled={busy}>Add custom field</button></form>
    </section>
  </section>;
}

const statusLabel = { pending: 'Awaiting review', active: 'Active', disabled: 'Access paused' };
const statusClass = { pending: 'pending', active: 'active', disabled: 'disabled' };

function AdminDriversPage() {
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  async function load() {
    setError('');
    try { setPayload(await apiGet('/api/v1/admin/drivers')); }
    catch (caught) { setError(caught.message || 'Driver accounts could not be loaded.'); }
  }
  useEffect(() => { load(); }, []);
  async function createDriver(event) {
    event.preventDefault(); setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate('/api/v1/admin/drivers', 'POST', { name, email, password });
      setName(''); setEmail(''); setPassword(''); setFlash({ type: 'success', text: response.message || 'Driver account created.' }); await load();
    } catch (caught) { setError(caught.message || 'Driver account could not be created.'); }
    finally { setBusy(false); }
  }
  async function changeStatus(driver, status) {
    setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/admin/drivers/${driver.id}/status`, 'PATCH', { status });
      setFlash({ type: 'success', text: response.message }); await load();
    } catch (caught) { setError(caught.message || 'Driver access could not be changed.'); }
    finally { setBusy(false); }
  }
  const counts = payload?.data?.counts || { total: 0, active: 0, disabled: 0 };
  const drivers = payload?.data?.drivers || [];
  return <section className="drivers-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / STAFF ACCESS</div><h1>Driver accounts<span className="title-period">.</span></h1><p>Create driver access for collection assignments and manage existing accounts.</p></div><span className="record-label">PICKUP OPERATIONS · STAFF</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}{error && <Flash flash={{ type: 'error', text: error }}/>}
    <div className="metric-strip drivers-metrics">{[['TOTAL DRIVERS',counts.total,'All driver accounts'],['ACTIVE',counts.active,'Eligible for pickup assignment'],['DISABLED',counts.disabled,'Access currently paused']].map(([label,value,note],index)=><article className={`metric-card metric-${index}`} key={label}><span>{label}</span><strong>{payload ? value : '—'}</strong><small>{note}</small></article>)}</div>
    <section className="driver-account-panel"><div className="waste-toolbar"><div><span className="eyebrow">PROVISION STAFF ACCESS</span><h2>Create a driver account</h2><p>Driver access is created by an administrator. Public sign-up cannot create staff roles.</p></div></div>
      <form className="driver-account-form" onSubmit={createDriver}>
        <label className="profile-field"><span>Driver name <b>*</b></span><input required autoComplete="name" maxLength={120} value={name} onChange={(event)=>setName(event.target.value)} placeholder="Full name"/></label>
        <label className="profile-field"><span>Work email <b>*</b></span><input required type="email" autoComplete="email" maxLength={190} value={email} onChange={(event)=>setEmail(event.target.value)} placeholder="name@organization.com"/></label>
        <label className="profile-field"><span>Initial password <b>*</b></span><input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(event)=>setPassword(event.target.value)} placeholder="At least 12 characters"/><small>Share this password securely with the driver. It is stored as a one-way hash.</small></label>
        <button className="button button-green" disabled={busy}>{busy ? 'Creating account…' : 'Create driver account'} <Icon name="arrow" size={15}/></button>
      </form>
    </section>
    <section className="driver-directory-panel"><div className="directory-toolbar"><div><h2>Driver directory</h2><span>{drivers.length} {drivers.length === 1 ? 'account' : 'accounts'} shown</span></div><span className="record-label">MAXIMUM 200 RECORDS</span></div>
      {error && !payload ? <div className="table-state table-error">Driver records could not be loaded.</div> : !payload ? <div className="table-state"><span className="spinner spinner-dark"/> Loading driver accounts…</div> : drivers.length ? <div className="directory-table-wrap"><table className="client-table"><thead><tr><th>DRIVER</th><th>ACCESS STATUS</th><th>CREATED</th><th className="table-action-head">ACCOUNT</th></tr></thead><tbody>{drivers.map((driver)=><tr key={driver.id}><td><span className="client-identity"><Avatar name={driver.name}/><span><b>{driver.name}</b><small>{driver.email}</small></span></span></td><td><span className={`status-pill status-${statusClass[driver.status]}`}><i/>{statusLabel[driver.status] || driver.status}</span></td><td className="date-cell">{new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(driver.created_at))}</td><td className="table-action">{driver.status === 'active' ? <button className="text-button" disabled={busy} onClick={()=>changeStatus(driver,'disabled')}>Disable access</button> : <button className="text-button" disabled={busy} onClick={()=>changeStatus(driver,'active')}>Restore access</button>}</td></tr>)}</tbody></table></div> : <div className="table-state empty-table"><div className="empty-table-icon"><Icon name="people" size={22}/></div><h3>No driver accounts yet</h3><p>Create an account above to make staff eligible for pickup assignments.</p></div>}
    </section>
  </section>;
}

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
  const counts = payload?.data?.counts || { total: 0, pending: 0, active: 0, disabled: 0 };
  const clients = payload?.data?.users || [];
  return <section className="directory-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / ACCOUNTS</div><h1>Client accounts<span className="title-period">.</span></h1><p>Review access requests and manage organization accounts.</p></div><span className="record-label">DIRECTORY <b>·</b> LIVE RECORDS</span></div>
    <div className="metric-strip">
      {[['TOTAL CLIENTS', counts.total, 'All registered clients'], ['PENDING REVIEW', counts.pending, 'Needs a decision'], ['ACTIVE CLIENTS', counts.active, 'Can sign in'], ['ACCESS PAUSED', counts.disabled, 'Currently disabled']].map(([label, value, note], index) => <article className={`metric-card metric-${index}`} key={label}><span>{label}</span><strong>{loading && !payload ? '—' : value}</strong><small>{note}</small></article>)}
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
  const [reviewRemarks, setReviewRemarks] = useState('');
  async function load() {
    setError('');
    try { const response = await apiGet(`/api/v1/admin/users/${id}`); setClient({ ...response.data.client, onboarding: response.data.onboarding }); }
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
  async function reviewProfile(decision) {
    const request = client?.onboarding?.latestRequest;
    if (!request) return;
    setBusy(true); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/admin/profile-requests/${request.id}`, 'PATCH', { decision, remarks: reviewRemarks });
      setFlash({ type: 'success', text: response.message }); setReviewRemarks(''); await load();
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
    {client.onboarding?.profile && <section className="onboarding-review"><div className="profile-section-head"><span>F1</span><div><h2>Industrial onboarding profile</h2><p>Profile state: {client.onboarding.profile.onboarding_status.replaceAll('_',' ')} · Version {client.onboarding.profile.version}</p></div></div>
      {(() => { const req = client.onboarding.latestRequest; const proposed = req?.status === 'pending' && req.proposed_profile ? req.proposed_profile : null; const p = proposed || client.onboarding.profile; const geo = p.geofence || { minLat:p.geofence_min_lat, minLng:p.geofence_min_lng, maxLat:p.geofence_max_lat, maxLng:p.geofence_max_lng }; const contacts = proposed?.contacts || p.contacts || []; return <>
        {req?.status === 'pending' && <div className="profile-notice"><b>{req.request_type === 'initial' ? 'Initial review' : 'Change request'}</b><span>{req.reason || 'No additional reason supplied.'}</span></div>}
        <div className="review-profile-grid"><div><small>COMPANY</small><b>{proposed?.companyName || p.company_name || '—'}</b></div><div><small>ADDRESS</small><b>{proposed?.address || p.address || '—'}</b></div><div><small>PRODUCTS</small><b>{proposed?.productsManufactured || p.products_manufactured || '—'}</b></div><div><small>CAPACITY</small><b>{proposed?.productionCapacity ?? p.production_capacity ?? '—'} {proposed?.productionCapacityUnit || p.production_capacity_unit || ''}</b></div><div><small>CPCB PORTAL ID</small><b>{proposed?.cpcbPortalId || p.cpcb_portal_id || '—'}</b></div><div><small>MANPOWER</small><b>{proposed?.manpower ?? p.manpower ?? '—'}</b></div><div><small>GEOFENCE BOUNDS</small><b>{[geo.minLat,geo.minLng,geo.maxLat,geo.maxLng].some((v)=>v!==null&&v!==undefined)?`${geo.minLat}, ${geo.minLng} → ${geo.maxLat}, ${geo.maxLng}`:'Not configured'}</b></div></div>
        <div className="review-contacts">{contacts.map((contact,index)=><div key={index}><b>Contact 0{index+1}</b><span>{contact.name || '—'} · {contact.designation || 'No designation'}</span><span>{contact.mobile || 'No mobile'} · {contact.email || 'No email'}</span><small>Mobile verification: {contact.mobile_verified_at ? 'Verified' : 'Not verified'} · Email verification: {contact.email_verified_at ? 'Verified' : 'Not verified'}</small></div>)}</div>
        {req?.status === 'pending' && <div className="profile-review-actions"><label className="profile-field"><span>Review remarks <small>Required when returning for changes.</small></span><textarea value={reviewRemarks} onChange={(e)=>setReviewRemarks(e.target.value)} rows="2" maxLength={1000}/></label><div><button className="button button-outline" disabled={busy || !reviewRemarks.trim()} onClick={()=>reviewProfile('rejected')}>Return for changes</button><button className="button button-green" disabled={busy} onClick={()=>reviewProfile('approved')}>{busy?'Saving…':'Approve profile'} <Icon name="check" size={15}/></button></div></div>}
      </>; })()}
    </section>}
  </section>;
}

function DocumentDate({ value }) {
  if (!value) return 'No expiry date recorded';
  const day = value instanceof Date ? value.toISOString().slice(0,10) : String(value).slice(0,10);
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(`${day}T00:00:00+05:30`));
}

function ClientStatutoryDocumentsPage() {
  const [documents, setDocuments] = useState([]); const [type, setType] = useState('Consent to Operate (CTO)');
  const [name, setName] = useState(''); const [validFrom, setValidFrom] = useState(''); const [validUntil, setValidUntil] = useState('');
  const [renewalApplied, setRenewalApplied] = useState(false); const [file, setFile] = useState(null);
  const fileInput = useRef(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [flash, setFlash] = useState(null);
  async function load() { setLoading(true); setError(''); try { setDocuments((await apiGet('/api/v1/clients/me/statutory-documents')).data.documents || []); } catch (caught) { setError(caught.message); } finally { setLoading(false); } }
  useEffect(() => { load(); }, []);
  async function submit(event) {
    event.preventDefault(); setError(''); setFlash(null); if (!file) { setError('Choose the document file to upload.'); return; }
    setBusy(true);
    try {
      const metadata = { documentType: type, documentName: name.trim(), validFrom: validFrom || null, validUntil: validUntil || null, renewalApplied };
      const result = await apiUpload('/api/v1/clients/me/statutory-documents', file, metadata);
      setFlash({ type: 'success', text: result.message }); setName(''); setValidFrom(''); setValidUntil(''); setRenewalApplied(false); setFile(null); if (fileInput.current) fileInput.current.value = ''; await load();
    } catch (caught) { setError(caught.message); } finally { setBusy(false); }
  }
  return <section className="waste-page statutory-page">
    <div className="page-title-row"><div><div className="eyebrow">CLIENT OPERATIONS / FORM 4</div><h1>Statutory documents<span className="title-period">.</span></h1><p>Keep approvals and renewal evidence together. Each upload is retained as a separate version for administrator review.</p></div><span className="record-label">PRIVATE RECORDS · INDIA / IST</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{ type: 'error', text: error }} onDismiss={() => setError('')}/>}
    <section className="waste-editor statutory-editor"><div className="waste-editor-head"><div><span className="eyebrow">NEW DOCUMENT VERSION</span><h2>Submit an approval record</h2><p>Upload a PDF or image. Validity dates are recorded as supplied and checked by an authorized reviewer.</p></div></div>
      <form className="statutory-form" onSubmit={submit}>
        <label className="profile-field"><span>Document type <b>*</b></span><select value={type} onChange={(event)=>setType(event.target.value)} disabled={busy}><option>Consent to Operate (CTO)</option><option>Ground Water NOC (CGWA)</option><option>PCB authorization</option><option>Other statutory approval</option></select></label>
        <label className="profile-field"><span>Document title <b>*</b></span><input required minLength="2" maxLength="180" value={name} onChange={(event)=>setName(event.target.value)} placeholder="Approval or certificate title" disabled={busy}/></label>
        <label className="profile-field"><span>Valid from</span><input type="date" value={validFrom} onChange={(event)=>setValidFrom(event.target.value)} disabled={busy}/></label>
        <label className="profile-field"><span>Valid until</span><input type="date" value={validUntil} min={validFrom || undefined} onChange={(event)=>setValidUntil(event.target.value)} disabled={busy}/></label>
        <label className="profile-field statutory-file-field"><span>Evidence file <b>*</b></span><input ref={fileInput} required type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event)=>setFile(event.target.files?.[0] || null)} disabled={busy}/><small>PDF, JPEG, PNG or WebP · maximum 10 MB · private access</small></label>
        <label className="statutory-renewal"><input type="checkbox" checked={renewalApplied} onChange={(event)=>setRenewalApplied(event.target.checked)} disabled={busy}/><span>Renewal has been applied for</span></label>
        <div className="waste-form-actions"><span>Submitted records cannot be edited in place. Upload a new version for renewal or correction.</span><button className="button button-green" disabled={busy}>{busy ? 'Uploading document…' : 'Submit for review'} <Icon name="arrow" size={15}/></button></div>
      </form>
    </section>
    <section className="statutory-history"><div className="waste-toolbar"><div><span className="eyebrow">DOCUMENT REGISTER</span><h2>Approval history</h2><p>All submitted versions for your organization.</p></div><span className="status-pill status-active">{documents.length} {documents.length === 1 ? 'record' : 'records'}</span></div>
      {loading ? <div className="waste-empty">Loading statutory documents…</div> : documents.length ? <div className="statutory-list">{documents.map((doc)=><article className="statutory-card" key={doc.id}><div className="statutory-card-main"><div><span className="eyebrow">{doc.document_type} · VERSION {doc.version}</span><h3>{doc.document_name}</h3><p>Valid {doc.valid_from ? `from ${DocumentDate({value:doc.valid_from})}` : 'from date not recorded'} · {DocumentDate({value:doc.valid_until})}</p>{doc.renewalApplied && <small className="statutory-renewal-note">Renewal applied for</small>}{doc.review_remarks && <p className="statutory-review-note">Reviewer: {doc.review_remarks}</p>}</div><span className={`status-pill statutory-status status-${doc.status === 'approved' ? 'active' : doc.status === 'changes_requested' ? 'disabled' : 'pending'}`}>{doc.status.replaceAll('_',' ')}</span></div><a className="button button-outline statutory-download" href={`/api/v1/document-files/${doc.id}`}>Download evidence <Icon name="arrow" size={14}/></a></article>)}</div> : <div className="waste-empty waste-empty-full"><b>No statutory documents submitted</b><span>Upload an approval above to start your organization’s Form 4 record.</span></div>}
    </section>
  </section>;
}

function AdminStatutoryDocumentsPage() {
  const [documents, setDocuments] = useState([]); const [filter, setFilter] = useState('pending'); const [remarks, setRemarks] = useState({});
  const [busyId, setBusyId] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [flash, setFlash] = useState(null);
  async function load(nextFilter = filter) { setLoading(true); setError(''); try { const suffix = nextFilter === 'all' ? '' : `?status=${encodeURIComponent(nextFilter)}`; setDocuments((await apiGet(`/api/v1/admin/documents${suffix}`)).data.documents || []); } catch (caught) { setError(caught.message); } finally { setLoading(false); } }
  useEffect(() => { load(filter); }, [filter]);
  async function review(event, doc, decision) { event.preventDefault(); setBusyId(doc.id); setError(''); setFlash(null); try { const result = await apiMutate(`/api/v1/admin/documents/${doc.id}/review`, 'PATCH', { decision, remarks: remarks[doc.id] || '' }); setFlash({type:'success', text:result.message}); await load(); } catch (caught) { setError(caught.message); } finally { setBusyId(null); } }
  return <section className="waste-page statutory-page admin-statutory-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / FORM 4</div><h1>Statutory documents<span className="title-period">.</span></h1><p>Review client approvals, validity dates and renewal submissions.</p></div><span className="record-label">PRIVATE EVIDENCE · AUTHORIZED ACCESS</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{type:'error',text:error}} onDismiss={()=>setError('')}/>}
    <section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">DOCUMENT QUEUE</span><h2>Client submissions</h2><p>Documents remain versioned; review decisions are recorded with reviewer and timestamp.</p></div><label className="statutory-filter"><span className="sr-only">Filter documents</span><select value={filter} onChange={(event)=>setFilter(event.target.value)}><option value="pending">Awaiting review</option><option value="expiring">Expires within 90 days</option><option value="expired">Expired</option><option value="approved">Approved</option><option value="changes_requested">Changes requested</option><option value="all">All records</option></select></label></div>
      {loading ? <div className="waste-empty">Loading document register…</div> : documents.length ? <div className="statutory-list">{documents.map((doc)=><article className="statutory-card admin-statutory-card" key={doc.id}><div className="statutory-card-main"><div><span className="eyebrow">{doc.document_type} · VERSION {doc.version}</span><h3>{doc.document_name}</h3><p><b>{doc.client_name}</b> · {doc.email}</p><p>Validity: {doc.valid_from ? DocumentDate({value:doc.valid_from}) : 'Not recorded'} to {DocumentDate({value:doc.valid_until})}</p>{doc.renewalApplied && <small className="statutory-renewal-note">Renewal applied for</small>}{doc.review_remarks && <p className="statutory-review-note">Previous review by {doc.reviewer_name || 'administrator'}{doc.reviewed_at ? ` on ${new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(doc.reviewed_at))}` : ''}: {doc.review_remarks}</p>}</div><span className={`status-pill statutory-status status-${doc.status === 'approved' ? 'active' : doc.status === 'changes_requested' ? 'disabled' : 'pending'}`}>{doc.status.replaceAll('_',' ')}</span></div><div className="statutory-admin-actions"><a className="button button-outline" href={`/api/v1/document-files/${doc.id}`}>Download private file <Icon name="arrow" size={14}/></a>{doc.status === 'pending_review' && <form className="statutory-review-form" onSubmit={(event)=>review(event,doc,'approved')}><label className="profile-field"><span>Review note <small>Required when requesting changes</small></span><textarea rows="2" maxLength="1000" value={remarks[doc.id] || ''} onChange={(event)=>setRemarks(current=>({...current,[doc.id]:event.target.value}))}/></label><div><button type="button" className="button button-outline" disabled={busyId===doc.id || !remarks[doc.id]?.trim()} onClick={(event)=>review(event,doc,'changes_requested')}>Request changes</button><button className="button button-green" disabled={busyId===doc.id}>{busyId===doc.id?'Saving…':'Approve document'} <Icon name="check" size={14}/></button></div></form>}</div></article>)}</div> : <div className="waste-empty waste-empty-full"><b>No documents match this filter</b><span>Choose another queue to review statutory records.</span></div>}
    </section>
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
    <Route path="/dashboard" element={<Protected client><DashboardPage/></Protected>}/>
    <Route path="/client/profile" element={<Protected client><ClientProfilePage/></Protected>}/>
    <Route path="/client/waste-disclosures" element={<Protected client><ClientWasteDisclosuresPage/></Protected>}/>
    <Route path="/client/daily-waste-logs" element={<Protected client><ClientDailyWasteLogsPage/></Protected>}/>
    <Route path="/client/documents" element={<Protected client><ClientStatutoryDocumentsPage/></Protected>}/>
    <Route path="/" element={loading ? <div className="page-loading"><span className="spinner spinner-dark"/> Opening your workspace…</div> : user ? <Navigate to={user.role === 'admin' ? '/admin' : user.role === 'driver' ? '/driver/pickups' : '/dashboard'} replace/> : <Navigate to="/login" replace/>}/>
    <Route path="/admin" element={<Protected admin><AdminDashboard/></Protected>}/>
    <Route path="/admin/clients" element={<Protected admin><ClientDirectory/></Protected>}/>
    <Route path="/admin/drivers" element={<Protected admin><AdminDriversPage/></Protected>}/>
    <Route path="/admin/clients/:id" element={<Protected admin><ClientDetail/></Protected>}/>
    <Route path="/admin/daily-waste-logs" element={<Protected admin><AdminDailyWasteLogsPage/></Protected>}/>
    <Route path="/admin/documents" element={<Protected admin><AdminStatutoryDocumentsPage/></Protected>}/>
    <Route path="/driver/pickups" element={<Protected role="driver"><DriverPickupsPage/></Protected>}/>
    <Route path="/admin/waste/reviews" element={<Protected admin><AdminWasteReviewsPage/></Protected>}/>
    <Route path="/admin/waste/settings" element={<Protected admin><AdminWasteSettingsPage/></Protected>}/>
    <Route path="*" element={<Protected><NotFound/></Protected>}/>
  </Routes></AuthContext.Provider>;
}
