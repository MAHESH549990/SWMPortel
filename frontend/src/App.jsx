import { PackingFields, SelectBags, BagScanner, BagIssue, ReceiveBags, toGrams } from './BagControls.jsx';
import AdminBroadcast from './AdminBroadcast.jsx';
import DocumentCalendar from './DocumentCalendar.jsx';
import DocumentPreview from './DocumentPreview.jsx';
import DispatchRegister from './DispatchRegister.jsx';
import BagRegister from './BagRegister.jsx';
import { PickupPhoto, PickupTimeline, SupervisorLocations, usePickupStatus } from './PickupEvidence.jsx';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, createContext, useContext } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiGet, apiMutate, apiUpload, getCsrfToken, replaceCsrfToken } from './api.js';
import { downloadXlsx } from './xlsx.js';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft, faArrowRight, faBell, faBorderAll, faCheck, faEye, faEyeSlash, faFileLines, faGear, faLeaf, faLock, faMagnifyingGlass, faUsers, faBars, faXmark } from '@fortawesome/free-solid-svg-icons';

const LazyPickupMap = lazy(() => import('./PickupMap.jsx'));
function PickupMap({ sessions }) {
  return <Suspense fallback={<p role="status">Loading map…</p>}><LazyPickupMap sessions={sessions}/></Suspense>;
}

const AuthContext = createContext(null);
const useAuth = () => useContext(AuthContext);
const homeForRole = (role) => role === 'admin' ? '/admin' : role === 'driver' ? '/driver/pickups' : ['supervisor','nagar_nigam'].includes(role) ? '/staff/workspace' : '/dashboard';

const iconSet = {
  leaf: faLeaf, grid: faBorderAll, people: faUsers, file: faFileLines, settings: faGear,
  search: faMagnifyingGlass, arrow: faArrowRight, lock: faLock, check: faCheck, bell: faBell,
  back: faArrowLeft, eye: faEye, 'eye-slash': faEyeSlash, menu: faBars, close: faXmark,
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
  const [needsVerification,setNeedsVerification] = useState(false);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={homeForRole(user.role)} replace/>;
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const signedIn = await login(email, password);
      navigate(homeForRole(signedIn.role), { replace: true, state: { flash: { type: 'success', text: `Welcome back, ${signedIn.name}.` } } });
    } catch (caught) {
      setNeedsVerification(caught.code === 'EMAIL_NOT_VERIFIED');
      setError(caught.message || 'Sign in could not be completed.');
    }
    finally { setBusy(false); }
  }
  return <AuthFrame mode="login">
    <Flash flash={error ? { type: 'error', text: error } : notice} onDismiss={() => { setError(''); setNotice(null); }}/>
    {needsVerification && <Link to="/verify-email" className="text-button">Request a new verification link</Link>}
    <form className="auth-form" onSubmit={submit}>
      <label className="field"><span>Work email</span><span className="input-wrap"><span className="field-icon">@</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" placeholder="name@organization.com" required maxLength={190}/></span></label>
      <PasswordField label="Password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password"/>
      <div className="form-meta"><span>Use your approved organization account.</span><Link to="/forgot-password">Forgot password?</Link></div>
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
  if (user) return <Navigate to={homeForRole(user.role)} replace/>;
  async function submit(event) {
    event.preventDefault(); setError('');
    if (password !== confirmation) return setError('The passwords do not match.');
    if (new TextEncoder().encode(password).length > 72) return setError('Choose a password up to 72 bytes long.');
    setBusy(true);
    try {
      const result = await signup({ name, email, password });
      navigate('/login', { replace: true, state: { flash: { type: 'success', text: result.message } } });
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

function AccountRecoveryPage({ mode }) {
  const [search] = useSearchParams();
  const token = search.get('token') || '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(null);
  const isReset = mode === 'reset';
  const isVerify = mode === 'verify';
  const actionName = isVerify ? 'Verify email' : isReset ? 'Reset password' : 'Send recovery link';

  async function verifyEmail() {
    setBusy(true);
    try {
      const result = await apiMutate('/api/v1/auth/email-verification/complete', 'POST', { token });
      setFlash({ type: 'success', text: result.message });
    } catch (err) { setFlash({ type: 'error', text: err.message }); }
    finally { setBusy(false); }
  }

  async function submit(event) {
    event.preventDefault(); setFlash(null);
    if (isReset && password !== confirmation) return setFlash({ type: 'error', text: 'The passwords do not match.' });
    setBusy(true);
    try {
      const path = isVerify ? '/api/v1/auth/email-verification/request' : isReset ? '/api/v1/auth/password-reset/complete' : '/api/v1/auth/password-reset/request';
      const body = isVerify || !isReset ? { email } : { token, password };
      const response = await apiMutate(path, 'POST', body);
      setFlash({ type: 'success', text: response.message });
    } catch (error) { setFlash({ type: 'error', text: error.message || 'The request could not be completed.' }); }
    finally { setBusy(false); }
  }

  return <AuthFrame mode={isReset ? 'signup' : 'login'}>
    <Flash flash={flash}/>
    {isVerify && token ? <div className="auth-result">
      {flash?.type !== 'success' && <><p>Confirm that you received this link at your email address.</p>
        <button type="button" className="button button-dark button-wide" disabled={busy} onClick={verifyEmail}>{busy ? 'Verifying…' : 'Verify email'}</button></>}
    </div> :
      <form className="auth-form" onSubmit={submit}>
        <div className="auth-form-bottom"><span>{isVerify ? 'Confirm your organization email' : isReset ? 'Choose a new account password' : 'Recover access to your account'}</span></div>
        {!isReset && <label className="field"><span>Work email</span><span className="input-wrap"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required maxLength={190}/></span></label>}
        {isReset && <><PasswordField label="New password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password"/><PasswordField label="Confirm new password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password"/></>}
        <button className="button button-dark button-wide" disabled={busy || (isReset && !token)}>{busy ? 'Please wait…' : actionName} <Icon name="arrow" size={16}/></button>
      </form>}
    <div className="auth-form-bottom"><span>Remembered your details?</span><Link to="/login">Return to sign in <Icon name="arrow" size={14}/></Link></div>
  </AuthFrame>;
}

function Avatar({ name }) {
  const initials = (name || 'U').trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  return <span className="avatar" aria-hidden="true">{initials}</span>;
}

function NotificationsCenter() {
  const navigate = useNavigate();
  const [noticeEmail,setNoticeEmail]=useState();
  const [savingEmail,setSavingEmail]=useState(false);
  async function changePreference(enabled) {
    const previous=noticeEmail;
    setNoticeEmail(enabled); setSavingEmail(true); setError('');
    try {
      const {data}=await apiMutate('/api/v1/notifications/me/notice-email','PATCH',{enabled});
      setNoticeEmail(data.noticeEmail);
    } catch (caught) { setNoticeEmail(previous); setError(caught.message); }
    finally { setSavingEmail(false); }
  }
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    setLoading(true); setError('');
    try { const result = (await apiGet('/api/v1/notifications/me')).data; setNoticeEmail(result.noticeEmail); setItems(result.notifications || []); setUnread(Number(result.unread || 0)); }
    catch (caught) { setError(caught.message || 'Notifications could not be loaded.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function markAllRead() {
    try { await apiMutate('/api/v1/notifications/me/read-all', 'PATCH', {}); setItems((current) => current.map((item) => ({ ...item, read_at: item.read_at || new Date().toISOString() }))); setUnread(0); }
    catch (caught) { setError(caught.message || 'Notifications could not be updated.'); }
  }
  async function openItem(item) {
    if (!item.read_at) {
      try { await apiMutate(`/api/v1/notifications/me/${item.id}/read`, 'PATCH', {}); setUnread((count) => Math.max(0, count - 1)); setItems((current) => current.map((row) => row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row)); }
      catch (caught) { setError(caught.message || 'Notification could not be updated.'); return; }
    }
    const href = typeof item.href === 'string' && item.href.startsWith('/') && !item.href.startsWith('//') && !item.href.includes('\\') ? item.href : null;
    if (href) { setOpen(false); navigate(href); }
  }
  return <div className="notification-center">
    <button className="notification-trigger" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} onClick={() => { const next = !open; setOpen(next); if (next && !savingEmail) load(); }}><Icon name="bell" size={16}/>{unread > 0 && <span className="notification-count">{unread > 99 ? '99+' : unread}</span>}</button>
    {open && <section className="notification-popover" aria-label="Notifications"><header><div><span className="eyebrow">WORKSPACE UPDATES</span><h2>Notifications</h2></div><button className="text-link" onClick={markAllRead} disabled={!unread}>Mark all read</button></header>
      {error && <p className="notification-error" role="alert">{error}</p>}
      {typeof noticeEmail==='boolean' && <label className="notice-check notice-preference">
        <input type="checkbox" checked={noticeEmail} disabled={loading || savingEmail} onChange={e=>changePreference(e.target.checked)}/>
        <span>Optional email notices{savingEmail && <small role="status">Saving…</small>}<small>Allow admin notices to the verified account or approved primary contact. Pickup codes and security messages stay separate.</small></span>
      </label>}
      {loading ? <p className="notification-empty">Loading updates…</p> : items.length ? <ul>{items.map((item) => <li key={item.id}><button className={`notification-item ${item.read_at ? '' : 'notification-unread'}`} onClick={() => openItem(item)}><span className={`notification-severity severity-${item.severity || 'info'}`}/><span><b>{item.title}</b><small>{item.message}</small><time>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(item.created_at))}</time></span></button></li>)}</ul> : !error && <p className="notification-empty">No notifications yet.</p>}
    </section>}
  </div>;
}

function PortalLayout({ children }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [flash, setFlash] = useState(location.state?.flash || null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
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
  useEffect(() => { setMobileNavOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    if (window.matchMedia('(max-width: 800px)').matches) document.body.style.overflow = 'hidden';
    const closeOnEscape = (event) => { if (event.key === 'Escape') setMobileNavOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [mobileNavOpen]);
  const admin = user?.role === 'admin';
  const driver = user?.role === 'driver';
  const scopedStaff = ['supervisor','nagar_nigam'].includes(user?.role);
  const quickLinks = driver
    ? [{ to: '/driver/pickups', label: 'My pickups', detail: 'View collection work assigned to you' }]
    : scopedStaff ? [{ to: '/staff/workspace', label: 'Scoped operations', detail: 'View only administrator-assigned clients and facilities' }]
    : admin
    ? [{ to: '/admin', label: 'Administration overview', detail: 'Client counts and pending work' }, { to: '/admin/clients', label: 'Client accounts', detail: 'Search and manage client access' }, { to: '/admin/drivers', label: 'Driver accounts', detail: 'Create and manage pickup staff access' }, { to: '/admin/staff-access', label: 'Supervisor and municipal access', detail: 'Create scoped staff accounts' }, { to: '/admin/waste/reviews', label: 'Waste reviews', detail: 'Review Form 2 disclosures' }, { to: '/admin/waste/settings', label: 'Waste setup', detail: 'Manage categories and custom fields' }, { to: '/admin/documents', label: 'Statutory documents', detail: 'Review Form 4 approvals and renewals' }, { to: '/admin/documentary-evidence', label: 'Form 5 evidence review', detail: 'Review transfer and recycling evidence' }, { to: '/admin/daily-waste-logs', label: 'Daily waste records', detail: 'Review measured client waste entries' }, { to: '/admin/mrf', label: 'MRF inventory', detail: 'Receive confirmed collections and dispatch stock' }, { to: '/admin/reports', label: 'Operational reports', detail: 'Material flow and date filtered totals' }, { to: '/admin/compliance', label: 'Compliance alerts', detail: 'Manage expiry and measured-weight alerts' }, { to: '/admin/evidence', label: 'Evidence register', detail: 'Search records and download CSV' }, { to: '/admin/audit', label: 'Audit activity', detail: 'Review privileged and record events' }]
    : [{ to: '/dashboard', label: 'Workspace overview', detail: 'View your account workspace' }, { to: '/client/profile', label: 'Company profile', detail: 'Complete industrial onboarding' }, { to: '/client/waste-disclosures', label: 'Waste disclosures', detail: 'Submit Form 2 waste streams' }, { to: '/client/daily-waste-logs', label: 'Daily waste log', detail: 'Record measured daily generation' }, { to: '/client/documents', label: 'Statutory documents', detail: 'Upload and track Form 4 records' }, { to: '/client/evidence', label: 'Documentary evidence', detail: 'Submit Form 5 transfer and recycling records' }];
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
    : scopedStaff ? [{ to: '/staff/workspace', label: 'Scoped operations', icon: 'grid' }]
    : admin
    ? [{ to: '/admin', label: 'Overview', icon: 'grid' }, { to: '/admin/clients', label: 'Client accounts', icon: 'people' }, { to: '/admin/drivers', label: 'Driver accounts', icon: 'people' }, { to: '/admin/staff-access', label: 'Supervisor access', icon: 'people' }, { to: '/admin/documents', label: 'Statutory documents', icon: 'file' }, { to: '/admin/documentary-evidence', label: 'Form 5 evidence', icon: 'file' }, { to: '/admin/daily-waste-logs', label: 'Daily waste records', icon: 'file' }, { to: '/admin/bags', label: 'Bag register', icon: 'file' }, { to: '/admin/pickup-tracking', label: 'Live pickup tracking', icon: 'grid' }, { to: '/admin/mrf', label: 'MRF inventory', icon: 'file' }, { to: '/admin/reports', label: 'Reports', icon: 'file' }, { to: '/admin/compliance', label: 'Compliance alerts', icon: 'file' }, { to: '/admin/evidence', label: 'Evidence register', icon: 'file' }, { to: '/admin/audit', label: 'Audit activity', icon: 'file' }, { to: '/admin/waste/reviews', label: 'Waste reviews', icon: 'file' }, { to: '/admin/waste/settings', label: 'Waste setup', icon: 'settings' }]
    : [{ to: '/dashboard', label: 'Overview', icon: 'grid' }, { to: '/client/profile', label: 'Company profile', icon: 'file' }, { to: '/client/waste-disclosures', label: 'Waste disclosures', icon: 'file' }, { to: '/client/daily-waste-logs', label: 'Daily waste log', icon: 'file' }, { to: '/client/bags', label: 'Bag register', icon: 'file' }, { to: '/client/documents', label: 'Statutory documents', icon: 'file' }, { to: '/client/evidence', label: 'Documentary evidence', icon: 'file' }];
  return <div className="portal-shell">
    <aside id="portal-sidebar" className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`} aria-label="Workspace navigation">
      <div className="sidebar-brand"><Brand inverse/></div>
      <div className="sidebar-caption">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">
        {navItems.map((item) => { const active = item.to === '/admin' ? location.pathname === '/admin' : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`); return <Link key={item.to} to={item.to} onClick={() => setMobileNavOpen(false)} className={`nav-link ${active ? 'nav-active' : ''}`}><Icon name={item.icon}/><span>{item.label}</span><span className="nav-chevron">›</span></Link>; })}
        <button className="nav-link guide-nav-link" onClick={() => { setMobileNavOpen(false); setGuideOpen(true); }}><Icon name="leaf"/><span>Waste handling reference</span><span className="nav-chevron">›</span></button>
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-rule"/>
        <div className="sidebar-user"><Avatar name={user?.name}/><span><b>{user?.name}</b><small>{(user?.role || '').replaceAll('_', ' ')}</small></span></div>
        <button className="signout-button" onClick={signOut}><span>Sign out</span><span>↗</span></button>
      </div>
    </aside>
    {mobileNavOpen && <button type="button" className="mobile-nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)}/>}
    <div className="portal-main">
      <header className="topbar"><button type="button" className="mobile-nav-toggle" aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={mobileNavOpen} aria-controls="portal-sidebar" onClick={() => setMobileNavOpen((open) => !open)}><Icon name={mobileNavOpen ? 'close' : 'menu'} size={19}/></button><div className="breadcrumb"><span>SWM Portal</span><b>/</b><strong>{admin ? 'Administration' : scopedStaff ? 'Scoped staff' : driver ? 'Pickup operations' : 'Workspace'}</strong></div><div className="topbar-right"><span className="secure-chip"><i/> SECURE WORKSPACE</span><NotificationsCenter/><button className="topbar-logout" onClick={signOut}>Sign out</button><Avatar name={user?.name}/></div></header>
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
  if (client && user.role !== 'client') return <Navigate to={homeForRole(user.role)} replace/>;
  if (role && !(Array.isArray(role) ? role.includes(user.role) : user.role === role)) return <Navigate to={homeForRole(user.role)} replace/>;
  return <PortalLayout>{children}</PortalLayout>;
}

function AdminDashboard() {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [flash, setFlash] = useState(null);
  const refreshInFlight = useRef(false);
  async function load() {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setError('');
    try { const response = await apiGet('/api/v1/admin/overview'); setSummary(response.data); setUpdatedAt(new Date()); }
    catch (caught) { setError(caught.message); }
    finally { setLoading(false); refreshInFlight.current = false; }
  }
  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30_000);
    const onVisibility = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  async function approve(id) {
    setBusyId(id); setFlash(null);
    try { const response = await apiMutate(`/api/v1/admin/users/${id}/status`, 'PATCH', { status: 'active' }); setFlash({ type: 'success', text: response.message }); await load(); }
    catch (caught) { setFlash({ type: 'error', text: caught.message }); }
    finally { setBusyId(null); }
  }
  const counts = summary?.counts || { total: 0, active: 0, pending: 0, disabled: 0 };
  const operations = summary?.operations;
  const weekly = operations?.weeklyCollection || [];
  const weeklyMax = Math.max(1, ...weekly.map((item) => Number(item.collectedKg || 0)));
  const total = counts.total || 0;
  return <section className="admin-overview">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / OVERVIEW</div><h1>Organization overview<span className="title-period">.</span></h1><p>Live client access, onboarding reviews and recent registrations.</p></div><div className="overview-refresh"><span className="record-label">{updatedAt ? `UPDATED ${new Intl.DateTimeFormat('en-IN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'}).format(updatedAt)} IST · AUTO REFRESH 30 SEC` : 'DATABASE SUMMARY · INDIA / IST'}</span><button className="button button-outline" onClick={load} disabled={loading}>Refresh overview</button></div></div>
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
    <section className="overview-panel admin-operations-panel">
      <div className="overview-panel-head"><div><span className="eyebrow">COLLECTION OPERATIONS · INDIA / IST</span><h2>Today at a glance</h2><p>Measured and confirmed activity from the selected business day.</p></div><Link className="text-link" to="/admin/reports">Operational reports <Icon name="arrow" size={14}/></Link></div>
      <div className="admin-operations-grid">
        <article><span>WASTE GENERATED TODAY</span><strong>{operations ? kg(operations.generatedTodayKg) : '—'}</strong></article>
        <article><span>COLLECTED TODAY</span><strong>{operations ? kg(operations.collectedTodayKg) : '—'}</strong></article>
        <article><span>PENDING COLLECTION</span><strong>{operations ? kg(operations.pendingCollectionKg) : '—'}</strong></article>
        <article><span>ACTIVE DRIVERS</span><strong>{summary ? counts.drivers_active || 0 : '—'}</strong></article>
        <article><span>DOCUMENTS EXPIRING · 30 DAYS</span><strong>{operations ? operations.expiringDocuments : '—'}</strong></article>
      </div>
      <div className="weekly-collection"><div className="weekly-collection-title"><div><span className="eyebrow">CONFIRMED PICKUPS</span><h3>Weekly collection</h3></div><span className="record-label">LAST 7 DAYS · KG</span></div>
        {weekly.length ? <div className="weekly-bars" role="img" aria-label={`Weekly collection totals: ${weekly.map((item) => `${item.date} ${kg(item.collectedKg)} kilograms`).join(', ')}`}>
          {weekly.map((item) => { const value = Number(item.collectedKg || 0); const height = value > 0 ? Math.max(8, value / weeklyMax * 100) : 2; return <div className="weekly-bar-item" key={item.date}><strong>{value > 0 ? kg(value) : '0'}</strong><i style={{height:`${height}%`}}/><span>{new Intl.DateTimeFormat('en-IN',{weekday:'short',timeZone:'Asia/Kolkata'}).format(new Date(`${item.date}T12:00:00+05:30`))}</span></div>; })}
        </div> : <div className="weekly-bars-empty">Weekly collection totals will appear when confirmed pickups are recorded.</div>}
      </div>
    </section>
    <AdminOperationalSummary/>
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
  const refreshInFlight = useRef(false);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (!active || refreshInFlight.current || document.visibilityState !== 'visible') return;
      refreshInFlight.current = true;
      const [profileResult, wasteResult] = await Promise.allSettled([
        apiGet('/api/v1/clients/me/profile'),
        apiGet('/api/v1/clients/me/waste-disclosures'),
      ]);
      if (active) {
        if (profileResult.status === 'fulfilled') { setOverview(profileResult.value.data); setError(''); }
        else setError(profileResult.reason.message);
        if (wasteResult.status === 'fulfilled') { setWasteOverview(wasteResult.value.data); setWasteError(''); }
        else setWasteError(wasteResult.reason.message);
        setLoading(false);
      }
      refreshInFlight.current = false;
    };
    refresh();
    const timer = setInterval(refresh, 30_000);
    const onVisibility = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility); };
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
  const [bagRules, setBagRules] = useState([]);
  const [packing, setPacking] = useState(null);
  const [bagSelection, setBagSelection] = useState({});
  const [logs, setLogs] = useState([]);
  const [form3Fields, setForm3Fields] = useState([]);
  const [customFields, setCustomFields] = useState({});
  const [streams, setStreams] = useState([]);
  const [allPickups, setPickups] = useState([]);
  const [pickups, pickupFilter, filtered] = usePickupStatus(allPickups);
  const [pickupSelection, setPickupSelection] = useState({});
  const [desiredPickupDate, setDesiredPickupDate] = useState('');
  const [disclosureId, setDisclosureId] = useState('');
  const [measuredOn, setMeasuredOn] = useState(indiaDateInput());
  const [weight, setWeight] = useState('');
  const [moisture, setMoisture] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [disclosureLoadError, setDisclosureLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pickupError, setPickupError] = useState('');
  const [flash, setFlash] = useState(null);
  const [confirmationIssueId, setConfirmationIssueId] = useState(null);
  const [confirmationRemarks, setConfirmationRemarks] = useState('');
  const [confirmationCodePickupId, setConfirmationCodePickupId] = useState(null);
  const [requiresRecipientCode, setRequiresRecipientCode] = useState(true);
  const [pickupEmailEnabled, setPickupEmailEnabled] = useState(false);
  const [confirmationCode, setConfirmationCode] = useState('');
  async function load() {
    setLoading(true);
    setError('');
    setPickupError('');
    const [logResult, disclosureResult, pickupResult] = await Promise.allSettled([
      apiGet('/api/v1/clients/me/daily-waste-logs'),
      apiGet('/api/v1/clients/me/waste-disclosures'),
      apiGet('/api/v1/clients/me/pickups'),
    ]);
    if (logResult.status === 'fulfilled') {
      setBagRules(logResult.value.data.bagTypes || []);
      setBagSelection({});
      setForm3Fields(logResult.value.data.fields || []);
      const availableById = new Map(pickupResult.status === 'fulfilled' ? (pickupResult.value.data.logs || []).map((log) => [String(log.id), log.availableWeightKg]) : []);
      setLogs((logResult.value.data.logs || []).map((log) => ({ ...log, categoryName: log.category_name, measuredOn: log.measured_on, availableWeightKg: availableById.get(String(log.id)) || 0 })));
      setPickupSelection((current) => Object.fromEntries(Object.entries(current).filter(([id]) => Number(availableById.get(id) || 0) > 0)));
    } else setError(logResult.reason.message);
    if (disclosureResult.status === 'fulfilled') {
      setDisclosureLoadError('');
      const approvedStreams = (disclosureResult.value.data.disclosures || []).filter((item) => item.status === 'approved');
      setStreams(approvedStreams);
      setDisclosureId((current) => approvedStreams.some((item) => String(item.id) === current) ? current : String(approvedStreams[0]?.id || ''));
    } else {
      setDisclosureLoadError(disclosureResult.reason.message);
      setError((current) => current ? `${current} ${disclosureResult.reason.message}` : disclosureResult.reason.message);
    }
    if (pickupResult.status === 'fulfilled') { setPickups(pickupResult.value.data.pickups || []); setRequiresRecipientCode(pickupResult.value.data.requiresRecipientCode !== false); setPickupEmailEnabled(pickupResult.value.data.pickupEmailEnabled === true); }
    else { setPickupError(pickupResult.reason.message); setPickups([]); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate('/api/v1/clients/me/daily-waste-logs', 'POST', {
        disclosureId: Number(disclosureId), measuredOn, measuredWeightKg: Number(weight),
        ...(packing && { packing: { ...packing, weights: packing.weights.map(Number) } }),
        moisturePercent: moisture === '' ? null : Number(moisture), notes, customFields,
      });
      setFlash({ type: 'success', text: response.message });
      setWeight(''); setMoisture(''); setNotes(''); setCustomFields({}); setPacking(null);
      await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  async function submitPickup(event) {
    event.preventDefault(); setBusy(true); setError(''); setFlash(null);
    const allocations = Object.entries(pickupSelection).filter(([, amount]) => Number(amount) > 0).map(([dailyLogId, requestedWeightKg]) => ({ dailyLogId: Number(dailyLogId), requestedWeightKg: Number(requestedWeightKg) }));
    for (const log of logs) {
      const bagIds = bagSelection[log.id];
      if (bagIds?.length) allocations.push({ dailyLogId: log.id, bagIds, requestedWeightKg:
        log.bags.filter(b => bagIds.includes(b.id)).reduce((sum,b) => sum + toGrams(b.net_kg),0)/1000 });
    }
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
  async function requestPickupConfirmationCode(pickupId) {
    setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/clients/me/pickups/${pickupId}/confirmation-code`, 'POST', {});
      setConfirmationCodePickupId(pickupId); setConfirmationCode(''); setFlash({ type: 'success', text: response.message });
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  async function confirmPickup(pickupId, decision) {
    setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/clients/me/pickups/${pickupId}/confirm`, 'PATCH', { decision, ...(decision === 'confirmed' ? { code: confirmationCode } : {}), remarks: decision === 'disputed' ? confirmationRemarks : '' });
      setFlash({ type: 'success', text: response.message }); setConfirmationIssueId(null); setConfirmationRemarks(''); setConfirmationCodePickupId(null); setConfirmationCode(''); await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  return <section className="waste-page daily-log-page">
    <div className="page-title-row"><div><div className="eyebrow">CLIENT OPERATIONS / FORM 3</div><h1>Daily waste log<span className="title-period">.</span></h1><p>Record measured generation for an approved waste stream. Each entry is retained as an operational record.</p></div><span className="record-label">WEIGHT IN KG · INDIA / IST</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{ type: 'error', text: error }} onDismiss={() => setError('')}/>}
    <section className="waste-editor daily-log-editor">
      <div className="waste-editor-head"><div><span className="eyebrow">NEW MEASUREMENT</span><h2>Record a daily entry</h2><p>Use the measured weight for the selected approved stream. Estimated Form 2 values remain separate.</p></div></div>
      {loading ? <div className="waste-empty" role="status">Loading approved waste streams…</div> : disclosureLoadError ? <div className="waste-empty waste-empty-full"><b>Could not load approved waste streams</b><span>{disclosureLoadError}</span><button type="button" className="button button-outline" onClick={load}>Retry</button></div> : streams.length === 0 ? <div className="waste-empty waste-empty-full"><b>No approved waste stream yet</b><span>Submit a Form 2 disclosure and wait for administrator approval before adding measured daily records.</span><Link to="/client/waste-disclosures" className="button button-outline">Open waste disclosures <Icon name="arrow" size={15}/></Link></div> : <form className="daily-log-form" onSubmit={submit}>
        <div className="waste-fields">
          <label className="profile-field"><span>Waste stream <b>*</b></span><select required value={disclosureId} onChange={(event) => {setDisclosureId(event.target.value);setPacking(null);}} disabled={loading || busy || !streams.length}><option value="">Choose an approved stream</option>{streams.map((item) => <option value={item.id} key={item.id}>{item.categoryName}</option>)}</select></label>
          <label className="profile-field"><span>Measurement date <b>*</b></span><input type="date" required max={indiaDateInput()} value={measuredOn} onChange={(event) => setMeasuredOn(event.target.value)} disabled={busy}/></label>
          <label className="profile-field"><span>Measured generation <b>*</b></span><div className="unit-input"><input type="number" min="0.001" max="1000000000" step="0.001" required value={weight} onChange={(event) => setWeight(event.target.value)} placeholder="0.000" disabled={busy}/><span>kg</span></div></label>
          <label className="profile-field"><span>Moisture content</span><div className="unit-input"><input type="number" min="0" max="100" step="0.01" value={moisture} onChange={(event) => setMoisture(event.target.value)} placeholder="Optional" disabled={busy}/><span>%</span></div></label>
          <label className="profile-field waste-span"><span>Record notes</span><textarea rows="3" maxLength="1000" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional context for this measurement" disabled={busy}/></label>
          <PackingFields rules={bagRules.filter(r => Number(r.category_id) === streams.find(s => String(s.id) === disclosureId)?.categoryId)} value={packing} change={setPacking} weight={weight} busy={busy}/>
          {form3Fields.map((field)=><label className="profile-field" key={field.field_key}><span>{field.label}{field.isRequired&&<b> *</b>}</span>{field.field_type==='textarea'?<textarea required={field.isRequired} rows="3" maxLength="4000" value={customFields[field.field_key]??''} onChange={(e)=>setCustomFields((current)=>({...current,[field.field_key]:e.target.value}))} disabled={busy}/>:field.field_type==='select'?<select required={field.isRequired} value={customFields[field.field_key]??''} onChange={(e)=>setCustomFields((current)=>({...current,[field.field_key]:e.target.value}))} disabled={busy}><option value="">Choose an option</option>{field.options.map((option)=><option key={option} value={option}>{option}</option>)}</select>:<input required={field.isRequired} type={field.field_type==='date'?'date':field.field_type==='number'?'number':'text'} maxLength={field.field_type==='text'?500:undefined} value={customFields[field.field_key]??''} onChange={(e)=>setCustomFields((current)=>({...current,[field.field_key]:e.target.value===''?'':field.field_type==='number'?Number(e.target.value):e.target.value}))} disabled={busy}/>}</label>)}
        </div>
        <div className="waste-form-actions"><span>Submitted records are immutable. Contact an administrator if a measurement needs correction.</span><div><button className="button button-green" disabled={busy || loading || !streams.length}>{busy ? 'Recording…' : 'Save daily record'} <Icon name="check" size={15}/></button></div></div>
      </form>}
    </section>
    <section className="daily-log-history"><div className="waste-toolbar"><div><span className="eyebrow">RECENT ACTIVITY</span><h2>Recorded measurements</h2><p>Latest 100 entries for your organization.</p></div><span className="status-pill status-active">{logs.length} {logs.length === 1 ? 'record' : 'records'}</span></div>
    {loading ? <div className="waste-empty">Loading daily records…</div> : logs.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>DATE</th><th>WASTE STREAM</th><th>MEASURED</th><th>MOISTURE</th><th>NOTES</th><th>ADDITIONAL DATA</th></tr></thead><tbody>{logs.map((item) => <tr key={item.id}><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(`${String(item.measured_on).slice(0,10)}T00:00:00+05:30`))}</td><td><b>{item.category_name}</b></td><td>{Number(item.measuredWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</td><td>{item.moisturePercent == null ? '—' : `${item.moisturePercent}%`}</td><td>{item.notes || '—'}</td><td>{Object.entries(item.customFields||{}).map(([key,value])=><small className="table-subline" key={key}>{key.replaceAll('_',' ')}: {String(value)}</small>)}</td></tr>)}</tbody></table></div> : <div className="waste-empty waste-empty-full"><b>No daily records yet</b><span>Once a Form 2 waste stream is approved, add measurements here to build the facility’s daily record.</span></div>}
    </section>
    <section className="daily-log-history pickup-request-section"><div className="waste-toolbar"><div><span className="eyebrow">FORM 3 / COLLECTION</span><h2>Request a pickup</h2><p>Request collection against measured waste. Each source record can only be allocated up to its available measured weight.</p></div></div>
      {pickupError && <><Flash flash={{ type: 'error', text: pickupError }}/><p className="pickup-driver-note">Pickup scheduling needs migrations 005 through 008. Check <code>/ready</code> to see which schema update is missing from the database used by this server.</p></>}
      {loading ? <div className="waste-empty" role="status">Loading available measured quantities…</div> : <form className="pickup-request-form" onSubmit={submitPickup}>
        <div className="pickup-available-list">{logs.filter((log) => log.availableWeightKg > 0).map((log) => log.bags?.length ? <SelectBags key={log.id} log={log} disabled={busy || !!pickupError} selected={bagSelection[log.id] || []} onSelect={ids => setBagSelection(prev => ({...prev, [log.id]:ids}))}/> : <label className="pickup-source-row" key={log.id}><span><b>{log.categoryName}</b><small>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(`${String(log.measuredOn).slice(0,10)}T00:00:00+05:30`))} · {Number(log.availableWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg available</small></span><span className="unit-input"><input aria-label={`Requested collection weight for ${log.categoryName}`} type="number" min="0" max={log.availableWeightKg} step="0.001" placeholder="0.000" value={pickupSelection[log.id] || ''} onChange={(event) => setPickupSelection((current) => ({ ...current, [log.id]: event.target.value }))} disabled={busy || Boolean(pickupError)}/><i>kg</i></span></label>)}
          {!loading && logs.every((log) => log.availableWeightKg <= 0) && <div className="waste-empty"><b>No measured quantity is available</b><span>Add a daily measurement first, or wait until an existing request is cancelled.</span></div>}
        </div>
        {!pickupError && <div className="pickup-request-actions"><label className="profile-field"><span>Preferred collection date <small>Optional</small></span><input type="date" min={indiaDateInput()} value={desiredPickupDate} onChange={(event) => setDesiredPickupDate(event.target.value)} disabled={busy}/></label><button className="button button-green" disabled={busy || loading || logs.every((log) => log.availableWeightKg <= 0)}>{busy ? 'Submitting…' : 'Submit pickup request'} <Icon name="arrow" size={15}/></button></div>}
      </form>}
      <div className="waste-toolbar pickup-history-heading"><div><span className="eyebrow">REQUEST HISTORY</span><h2>Collection requests</h2></div><span className="status-pill status-active">{pickups.length} {pickups.length === 1 ? 'request' : 'requests'}</span></div>
    {allPickups.length > 0 && pickupFilter}
      {loading ? <div className="waste-empty">Loading pickup requests…</div> : pickupError ? null : pickups.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>REQUEST</th><th>STATUS</th><th>WEIGHT</th><th>DRIVER / VEHICLE</th><th>SCHEDULE</th><th>ACTION</th></tr></thead><tbody>{pickups.map((pickup) => <tr key={pickup.id}><td>#{pickup.id}<PickupTimeline id={pickup.id}/><small className="table-subline">{pickup.logCount} measured source{Number(pickup.logCount) === 1 ? '' : 's'}</small></td><td><span className={`status-pill ${['assigned','driver_picked','supervisor_reviewed','completed'].includes(pickup.status) ? 'status-active' : ''}`}>{pickup.status.replaceAll('_', ' ')}</span></td><td>{Number(pickup.requestedWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg{pickup.actualWeightKg != null && <small className="table-subline">Driver reports {Number(pickup.actualWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg · client {pickup.client_confirmation_status?.replaceAll('_',' ') || 'pending'}</small>}{pickup.client_confirmation_remarks && <small className="table-subline">Client note: {pickup.client_confirmation_remarks}</small>}</td><td>{pickup.driver_name || 'Awaiting assignment'}{pickup.vehicle_number && <small className="table-subline">{pickup.vehicle_number}</small>}</td><td>{pickup.scheduled_at ? new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(pickup.scheduled_at)) : pickup.desired_date ? String(pickup.desired_date).slice(0,10) : 'Not scheduled'}</td><td className="pickup-client-actions">{pickup.review_status === 'correction_requested' ? <span>Driver correction requested</span> : pickup.photoUploaded && <PickupPhoto id={pickup.id} submitted={pickup.actualWeightKg != null}/>} {pickup.status === 'requested' && <button className="button button-outline pickup-cancel-button" disabled={busy} onClick={() => cancelPickup(pickup.id)}>Cancel</button>}{pickup.status === 'supervisor_reviewed' && pickup.client_confirmation_status === 'pending' && <><div className="pickup-confirmation-actions">{!requiresRecipientCode ? <button className="button button-green pickup-cancel-button" disabled={busy} onClick={() => confirmPickup(pickup.id,'confirmed')}>Confirm receipt</button> : !pickupEmailEnabled ? <span className="pickup-driver-note">Confirmation is paused until your administrator enables email. A pickup code is required.</span> : confirmationCodePickupId !== pickup.id ? <button className="button button-green pickup-cancel-button" disabled={busy} onClick={() => requestPickupConfirmationCode(pickup.id)}>Send confirmation code</button> : <div className="pickup-dispute-form"><p className="pickup-driver-note">Enter the code sent to your verified primary contact email.</p><label className="profile-field"><span>Confirmation code</span><input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength="6" pattern="[0-9]{6}" value={confirmationCode} onChange={(event)=>setConfirmationCode(event.target.value.replace(/\D/g,'').slice(0,6))} disabled={busy}/></label><button className="button button-green pickup-cancel-button" disabled={busy || confirmationCode.length!==6} onClick={() => confirmPickup(pickup.id,'confirmed')}>Confirm receipt</button><button className="text-button" disabled={busy} onClick={() => requestPickupConfirmationCode(pickup.id)}>Resend code</button></div>}</div><button className="text-button" disabled={busy} onClick={() => { setConfirmationIssueId(confirmationIssueId === pickup.id ? null : pickup.id); setConfirmationRemarks(''); }}>Report an issue</button>{confirmationIssueId === pickup.id && <div className="pickup-dispute-form"><label className="profile-field"><span>What needs review?</span><textarea rows="2" maxLength="1000" required value={confirmationRemarks} onChange={(event)=>setConfirmationRemarks(event.target.value)}/></label><button className="button button-outline pickup-cancel-button" disabled={busy || !confirmationRemarks.trim()} onClick={() => confirmPickup(pickup.id,'disputed')}>Send issue to admin</button></div>}</>}</td></tr>)}</tbody></table></div> : <div className="waste-empty"><span>{filtered ? "No requests match this status." : "No pickup requests have been submitted."}</span></div>}
    </section>
  </section>;
}

function insightParams(filters) {
  return new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== '' && value != null)).toString();
}
function kg(value) {
  if (value == null) return 'Not recorded';
  return `${Number(value).toLocaleString('en-IN',{minimumFractionDigits:3,maximumFractionDigits:3})} kg`;
}
function InsightFilters({ filters, setFilters, options, evidence = false, onSubmit }) {
  return <form className="insight-filters" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
    <label className="profile-field"><span>From (IST)</span><input type="date" value={filters.dateFrom || ''} onChange={(event) => setFilters({ ...filters, dateFrom: event.target.value })}/></label>
    <label className="profile-field"><span>To (IST)</span><input type="date" value={filters.dateTo || ''} onChange={(event) => setFilters({ ...filters, dateTo: event.target.value })}/></label>
    <label className="profile-field"><span>Client</span><select value={filters.clientId || ''} onChange={(event) => setFilters({ ...filters, clientId: event.target.value })}><option value="">All clients</option>{(options.clients || []).map((client) => <option key={client.id} value={client.id}>{client.name} · {client.email}</option>)}</select></label>
    <label className="profile-field"><span>Facility</span><select value={filters.facilityId || ''} onChange={(event) => setFilters({ ...filters, facilityId: event.target.value })}><option value="">All MRF facilities</option>{(options.facilities || []).map((item) => <option key={item.id} value={item.id}>{item.facilityName}{item.status === 'disabled' ? ' · disabled' : ''}</option>)}</select></label>
    <label className="profile-field"><span>Waste stream</span><select value={filters.categoryId || ''} onChange={(event) => setFilters({ ...filters, categoryId: event.target.value })}><option value="">All streams</option>{(options.categories || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    {evidence && <><label className="profile-field"><span>Record section</span><select value={filters.section || 'all'} onChange={(event) => setFilters({ ...filters, section: event.target.value })}><option value="all">All sections</option><option value="daily-log">Measured daily logs</option><option value="pickup">Pickup chain of custody</option><option value="statutory-document">Statutory documents</option><option value="mrf-movement">MRF movements</option></select></label><label className="profile-field"><span>Document dates</span><select value={filters.documentDateMode || 'validity'} onChange={(event) => setFilters({ ...filters, documentDateMode: event.target.value })}><option value="validity">Validity overlaps range</option><option value="uploaded">Uploaded during range</option></select></label><label className="profile-field"><span>Search text or record ID</span><input value={filters.q || ''} maxLength="120" onChange={(event) => setFilters({ ...filters, q: event.target.value })} placeholder="Client, category, document, ID"/></label></>}
    <div className="insight-filter-actions"><button className="button button-green">Apply filters</button><button type="button" className="button button-outline" onClick={() => { const cleared = evidence ? { section: 'all', documentDateMode: 'validity' } : {}; setFilters(cleared); onSubmit(cleared); }}>Clear</button></div>
  </form>;
}

function AdminOperationalSummary() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let active = true;
    let inFlight = false;
    const refresh = async () => {
      if (!active || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try { const result = await apiGet('/api/v1/admin/insights/reports/overview'); if (active) setData(result.data); }
      catch { /* Keep the last successful dashboard snapshot visible during a transient outage. */ }
      finally { inFlight = false; }
    };
    refresh();
    const timer = setInterval(refresh, 30_000);
    const onVisibility = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  const items = [['MEASURED',data?.quantitiesKg.generatedKg],['COLLECTED',data?.quantitiesKg.collectedKg],['ACCEPTED INTO MRF',data?.quantitiesKg.receivedKg],['DISPATCHED',data?.quantitiesKg.dispatchedKg],['RECOVERED',data?.quantitiesKg.recoveredKg],['POST-ACCEPTANCE REJECTED',data?.quantitiesKg.postAcceptanceRejectedKg],['PROCESS LOSS',data?.quantitiesKg.processingLossKg],['CURRENT STOCK',data?.quantitiesKg.closingKg]];
  return <section className="overview-panel material-flow-overview"><div className="overview-panel-head"><div><span className="eyebrow">MATERIAL FLOW · ALL AVAILABLE RECORDS</span><h2>Operational totals</h2><p>Stages come from separate source records and should not be added together.</p></div><Link className="text-link" to="/admin/reports">Open reports <Icon name="arrow" size={14}/></Link></div><div className="flow-summary-grid">{items.map(([label,value]) => <div key={label}><span>{label}</span><b>{data ? kg(value) : '—'}</b></div>)}</div>{data && <small className="flow-summary-foot">“Accepted into MRF” is accepted receipt weight. Process loss is recorded from the processing operation; current stock follows signed ledger movements.</small>}</section>;
}

function AdminReportsPage() {
  const [filters, setFilters] = useState({});
  const [options, setOptions] = useState({ clients: [], facilities: [], categories: [] });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function load(selectedFilters = filters) { setLoading(true); setError(''); try { const query = insightParams(selectedFilters); const [filterResult, report] = await Promise.all([apiGet('/api/v1/admin/insights/filters'), apiGet(`/api/v1/admin/insights/reports/summary${query ? `?${query}` : ''}`)]); setOptions(filterResult.data); setData(report.data); } catch (caught) { setError(caught.message); } finally { setLoading(false); } }
  useEffect(() => { load(); }, []);
  const amounts = data?.quantitiesKg || {};
  function exportReport() { if (!data) return; const q=Object.entries(filters).map(([key,value])=>`${key}: ${value}`).join('; ') || 'All available records'; const rows=[['SWM Portal operational report'],['Scope',q],['Metric','Quantity (kg)'],['Measured generation',amounts.generatedKg],['Collected',amounts.collectedKg],['MRF accepted receipt',amounts.receivedKg],['MRF dispatched',amounts.dispatchedKg],['Recovered output',amounts.recoveredKg],['Post-acceptance rejected',amounts.postAcceptanceRejectedKg],['Processing loss',amounts.processingLossKg],['Opening MRF stock',amounts.openingKg],['Closing MRF stock',amounts.closingKg],[],['Waste stream','Inward (kg)','Outward (kg)'],...data.materialFlowByCategory.map((item)=>[item.categoryName,item.inwardKg,item.outwardKg])]; downloadXlsx('swm-operational-report.xlsx',rows); }
  return <section className="insight-page"><div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / REPORTS</div><h1>Operational reports<span className="title-period">.</span></h1><p>Track measured, collected and MRF material flows against their source records.</p></div><div className="insight-page-actions"><button className="button button-outline" onClick={()=>window.print()}>Print / Save PDF</button><button className="button button-green" disabled={!data} onClick={exportReport}>Download Excel workbook</button></div></div>{error && <div className="overview-error"><span>{error}</span><button className="text-button" onClick={load}>Retry</button></div>}<section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">REPORT SCOPE</span><h2>Choose filters</h2><p>Daily logs use measured dates. Pickup and MRF movements use their recorded completion or movement timestamps.</p></div></div><InsightFilters filters={filters} setFilters={setFilters} options={options} onSubmit={load}/></section>
    <div className="insight-metrics">{[['Measured generation',amounts.generatedKg,'Form 3 measured entries'],['Collected',amounts.collectedKg,'Completed and client-confirmed pickup source weights'],['MRF accepted receipt',amounts.receivedKg,'Accepted material added to MRF inventory'],['MRF dispatched',amounts.dispatchedKg,'Dispatch quantities allocated from stock'],['Recovered output',amounts.recoveredKg,'Material created by processing'],['Post-acceptance rejected',amounts.postAcceptanceRejectedKg,'Audited stock rejected after receipt'],['Processing loss',amounts.processingLossKg,'Input less recovered output'],['Opening MRF stock',amounts.openingKg,'Balance immediately before start date'],['Closing MRF stock',amounts.closingKg,'Balance at end of date range']].map(([label,value,hint])=><article key={label}><span>{label}</span><strong>{loading?'—':value == null ? 'Not attributed' : kg(value)}</strong><small>{hint}</small></article>)}</div>
    {data && <section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">CATEGORY MOVEMENTS</span><h2>Material flow by stream</h2><p>Inbound and outbound MRF ledger weights in the selected range. Client-specific breakdown is reflected in the totals above.</p></div></div>{filters.clientId ? <div className="waste-empty">Category-wide MRF movement is omitted when a single client is selected because dispatches can be pooled across client lots.</div> : data.materialFlowByCategory.length ? <div className="waste-table-wrap report-mobile-wrap"><table className="client-table report-mobile-table report-category-table"><thead><tr><th>WASTE STREAM</th><th>INWARD</th><th>OUTWARD</th><th>NET MOVEMENT</th></tr></thead><tbody>{data.materialFlowByCategory.map((item)=><tr key={item.categoryId}><td data-label="Waste stream">{item.categoryName}</td><td data-label="Inward">{kg(item.inwardKg)}</td><td data-label="Outward">{kg(item.outwardKg)}</td><td data-label="Net movement">{kg(Number(item.inwardKg)-Number(item.outwardKg))}</td></tr>)}</tbody></table></div>:<div className="waste-empty">No category movement records in this range.</div>}</section>}
    {data && <section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">CURRENT STOCK CONTROL</span><h2>Ledger reconciliation</h2><p>Compares each facility and stream’s ledger balance with receipt-lot balances after FIFO dispatch allocations.</p></div><span className={`status-pill ${data.reconciliation.length?'status-pending':'status-active'}`}>{filters.clientId?'Not scoped to one client':data.reconciliation.length?`${data.reconciliation.length} exception${data.reconciliation.length===1?'':'s'}`:'Reconciled'}</span></div>{filters.clientId?<div className="waste-empty">Stock reconciliation is facility-wide; clear the client filter to inspect it.</div>:data.reconciliation.length?<div className="waste-table-wrap report-mobile-wrap"><table className="client-table report-mobile-table report-reconciliation-table"><thead><tr><th>FACILITY</th><th>WASTE STREAM</th><th>LEDGER BALANCE</th><th>SOURCE LOT BALANCE</th><th>DIFFERENCE</th></tr></thead><tbody>{data.reconciliation.map((item)=><tr key={`${item.facilityId}-${item.categoryId}`}><td data-label="Facility">{item.facilityName}</td><td data-label="Waste stream">{item.categoryName}</td><td data-label="Ledger balance">{kg(item.ledgerKg)}</td><td data-label="Source lot balance">{kg(item.sourceLotKg)}</td><td data-label="Difference"><b>{kg(item.differenceKg)}</b></td></tr>)}</tbody></table></div>:<div className="waste-empty"><b>Inventory balances reconcile</b><span>No negative stock or receipt-lot discrepancy is currently recorded.</span></div>}</section>}
    {data && <div className="overview-error insight-limitations"><span>{data.definitions.unsupported} Quantity stages are independent and are not combined into a single “total waste” figure.</span><Link className="text-link" to="/admin/evidence">Open evidence register <Icon name="arrow" size={14}/></Link></div>}
  </section>;
}

function AdminCompliancePage() {
  const [delivery,setDelivery] = useState(null);
  const [rules, setRules] = useState([]); const [findings, setFindings] = useState([]);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(''); const [flash, setFlash] = useState(null);
  const [form, setForm] = useState({ ruleKey: 'document-renewal', ruleType: 'document_expiry', subjectType: 'all', daysBefore: '30', repeatEveryDays: '7', enabled: true });
  async function load() {
    setLoading(true); setError('');
    try { const [ruleResult, findingResult] = await Promise.all([apiGet('/api/v1/admin/compliance/rules'), apiGet('/api/v1/admin/compliance/findings')]); setDelivery(ruleResult.data.delivery); setRules(ruleResult.data.rules || []); setFindings(findingResult.data.findings || []); }
    catch (caught) { setError(caught.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function saveRule(event) {
    event.preventDefault(); setBusy(true); setError(''); setFlash(null);
    try {
      const payload = { ...form, daysBefore: Number(form.daysBefore), repeatEveryDays: form.repeatEveryDays ? Number(form.repeatEveryDays) : null };
      const result = await apiMutate('/api/v1/admin/compliance/rules', 'POST', payload);
      setRules(result.data.rules || []); setFlash({ type: 'success', text: result.message });
      const refreshed = await apiGet('/api/v1/admin/compliance/findings'); setFindings(refreshed.data.findings || []);
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  async function runReminders() {
    setBusy(true); setError(''); setFlash(null);
    try { const result = await apiMutate('/api/v1/admin/compliance/run', 'POST', {}); setFlash({ type: 'success', text: `${result.message} ${result.data.notificationsCreated} notification(s) created from ${result.data.examined} finding(s).` }); await load(); }
    catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  return <section className="insight-page compliance-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / COMPLIANCE</div><h1>Compliance alerts<span className="title-period">.</span></h1><p>Review statutory document expiry, Form 2 thresholds, overdue pickups and stale location sessions.</p></div><div className="insight-page-actions"><button className="button button-outline" onClick={load} disabled={loading || busy}>Refresh findings</button><button className="button button-green" onClick={runReminders} disabled={busy || loading}>{busy ? 'Working…' : 'Run alert check'}</button></div></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{ type: 'error', text: error }} onDismiss={() => setError('')}/>}
    {delivery && <aside className="profile-notice" aria-label="Email settings">
      <b>{delivery.enabled ? 'Email configured' : 'Email delivery is off'}</b>
      <span>{delivery.queued} queued · {delivery.sending} sending · {delivery.failed} failed</span>
      {!delivery.enabled && <span>Configure a verified sender and a Resend sending key on the server. Account verification and recovery are unavailable.{delivery.codeRequired && ' Pickup confirmation also requires email.'}</span>}
    </aside>}
    <AdminBroadcast/>
    <section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">ALERT RULES</span><h2>Configure compliance checks</h2><p>Disabled rules are saved without sending client notifications. Use “all” to include every document type or waste stream.</p></div><span className="status-pill status-active">{rules.filter((rule) => rule.enabled).length} enabled</span></div>
      <form className="insight-filters compliance-rule-form" onSubmit={saveRule}>
        <label className="profile-field"><span>Rule key</span><input required minLength="3" maxLength="64" pattern="[a-z][a-z0-9_-]{2,63}" value={form.ruleKey} onChange={(event) => setForm({ ...form, ruleKey: event.target.value })}/></label>
        <label className="profile-field"><span>Check</span><select value={form.ruleType} onChange={(event) => setForm({ ...form, ruleType: event.target.value })}><option value="document_expiry">Statutory document expiry</option><option value="waste_threshold">Uncollected weight or pickup interval</option></select></label>
        <label className="profile-field"><span>Document type / stream code</span><input required maxLength="64" pattern="[a-zA-Z0-9_-]+" value={form.subjectType} onChange={(event) => setForm({ ...form, subjectType: event.target.value })} placeholder="all"/></label>
        <label className="profile-field"><span>Alert before expiry (days)</span><input type="number" min="0" max="365" value={form.daysBefore} onChange={(event) => setForm({ ...form, daysBefore: event.target.value })} disabled={form.ruleType === 'waste_threshold'}/></label>
        <label className="profile-field"><span>Repeat after (days)</span><input type="number" min="1" max="365" value={form.repeatEveryDays} onChange={(event) => setForm({ ...form, repeatEveryDays: event.target.value })} placeholder="Leave empty for once"/></label>
        <label className="compliance-toggle"><input type="checkbox" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })}/> Enable this rule</label>
        <div className="insight-filter-actions"><button className="button button-green" disabled={busy}>{busy ? 'Saving…' : 'Save alert rule'}</button></div>
      </form>
      {loading ? <div className="waste-empty">Loading alert rules…</div> : rules.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>RULE</th><th>CHECK</th><th>SCOPE</th><th>LEAD TIME</th><th>REPEAT</th><th>STATUS</th></tr></thead><tbody>{rules.map((rule) => <tr key={rule.id}><td><b>{rule.ruleKey}</b></td><td>{rule.ruleType === 'document_expiry' ? 'Document expiry' : 'Weight threshold'}</td><td>{rule.subjectType}</td><td>{rule.ruleType === 'document_expiry' ? `${rule.daysBefore} days` : 'Threshold breach'}</td><td>{rule.repeatEveryDays ? `Every ${rule.repeatEveryDays} days` : 'Once'}</td><td><span className={`status-pill ${rule.enabled ? 'status-active' : ''}`}>{rule.enabled ? 'Enabled' : 'Disabled'}</span></td></tr>)}</tbody></table></div> : <div className="waste-empty">No configurable compliance rules yet. Overdue-pickup and stale-location alerts run independently when reminders are enabled.</div>}
    </section>
    <section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">CURRENT FINDINGS</span><h2>Items requiring attention</h2><p>Findings include documents, measured weights, scheduled pickups and active GPS sessions.</p></div><span className="status-pill status-pending">{findings.length} shown</span></div>
      {loading ? <div className="waste-empty">Checking compliance records…</div> : findings.length ? <div className="statutory-list">{findings.map((item) => <article className="statutory-card compliance-finding" key={`${item.ruleId ?? item.sourceType}-${item.sourceType}-${item.sourceId}`}><div className="statutory-card-main"><div><span className="eyebrow">{item.sourceType.replaceAll('_', ' ')} · RECORD #{item.sourceId} · {item.ruleKey || 'automatic'}</span><h3>{item.title}</h3><p><b>{item.clientName}</b>{item.clientEmail ? ` · ${item.clientEmail}` : ''}</p><p>{item.message}</p>{item.remindersPaused && <p>New reminders paused for this certificate version.</p>}</div><span className={`status-pill ${item.severity === 'error' ? 'status-disabled' : 'status-pending'}`}>{item.severity}</span></div></article>)}</div> : <div className="waste-empty"><b>No current findings</b><span>Document and weight alerts follow enabled rules. Overdue-pickup and stale-location alerts are checked automatically.</span></div>}
    </section>
  </section>;
}

function AdminEvidencePage() {
  const [filters, setFilters] = useState({ section: 'all', documentDateMode: 'validity' });
  const [options, setOptions] = useState({ clients: [], facilities: [], categories: [] });
  const [records, setRecords] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(50);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  async function load(selectedFilters = filters, offset = 0, append = false) { setLoading(true); setError(''); try { const [filterResult, result] = await Promise.all([apiGet('/api/v1/admin/insights/filters'),apiGet(`/api/v1/admin/insights/evidence?${insightParams({ ...selectedFilters, offset })}`)]); setOptions(filterResult.data); setRecords((current)=>append?[...current,...(result.data.records||[])]:result.data.records||[]); setHasMore(Boolean(result.data.hasMore)); setNextOffset(Number(result.data.nextOffset)||0); } catch (caught) { setError(caught.message); if(!append)setRecords([]); } finally { setLoading(false); } }
  useEffect(() => { load(); }, []);
  async function downloadCsv() {
    setExporting(true); setError('');
    try {
      const token = await getCsrfToken();
      const response = await fetch(`/api/v1/admin/insights/evidence/export.csv?${insightParams(filters)}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': token, Accept: 'text/csv, application/json' } });
      if (!response.ok) { let message = 'Evidence export could not be completed.'; try { const payload = await response.json(); message = payload?.error?.message || message; } catch {} throw new Error(message); }
      const fileUrl = URL.createObjectURL(await response.blob()); const anchor = document.createElement('a'); anchor.href = fileUrl; anchor.download = 'swm-evidence-register.csv'; anchor.click(); setTimeout(()=>URL.revokeObjectURL(fileUrl),1000);
    } catch (caught) { setError(caught.message); }
    finally { setExporting(false); }
  }
  return <section className="insight-page"><div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / TRACEABILITY</div><h1>Evidence register<span className="title-period">.</span></h1><p>Search measured logs, pickup evidence, statutory-document validity and MRF material movements.</p></div><div className="insight-page-actions"><button className="button button-outline" onClick={()=>window.print()}>Print / Save PDF</button><button className="button button-green" disabled={exporting} onClick={downloadCsv}>{exporting?'Preparing CSV…':'Download CSV'}</button></div></div>{error && <div className="overview-error"><span>{error}</span><button className="text-button" onClick={load}>Retry</button></div>}<section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">SEARCH SCOPE</span><h2>Filter the register</h2><p>Document date mode controls whether the range matches validity dates or upload timestamps.</p></div></div><InsightFilters filters={filters} setFilters={setFilters} options={options} evidence onSubmit={load}/></section><section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">MATCHING RECORDS</span><h2>Evidence timeline</h2><p>Results load 50 at a time, newest first. Private evidence links still require your administrator session.</p></div><span className="status-pill status-active">{loading?'…':records.length} records</span></div>{loading && !records.length ? <div className="waste-empty">Searching authorized records…</div> : records.length ? <><div className="waste-table-wrap"><table className="client-table"><thead><tr><th>DATE</th><th>SECTION / RECORD</th><th>CLIENT / SOURCE</th><th>STREAM / TYPE</th><th>QUANTITY</th><th>STATUS / DETAILS</th><th>EVIDENCE</th></tr></thead><tbody>{records.map((item,index)=><tr key={`${item.section}-${item.recordId}-${index}`}><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',...(item.section==='daily-log'||(item.section==='statutory-document'&&filters.documentDateMode!=='uploaded')?{}:{timeStyle:'short'}),timeZone:'Asia/Kolkata'}).format(new Date(item.recordDate))}</td><td><b>{item.section.replaceAll('-',' ')}</b><small className="table-subline">#{item.recordId}</small></td><td>{item.clientName || 'Unattributed'}<small className="table-subline">{item.clientEmail || '—'}</small></td><td>{item.categoryName || '—'}</td><td>{item.quantityKg == null ? '—' : kg(item.quantityKg)}</td><td><b>{item.status}</b><small className="table-subline">{item.details}</small></td><td>{item.evidenceUrl ? <a className="text-link" href={item.evidenceUrl} target="_blank" rel="noreferrer">Open private file ↗</a> : 'Reference only'}</td></tr>)}</tbody></table></div>{hasMore&&<div className="audit-load-more"><button className="button button-outline" disabled={loading} onClick={()=>load(filters,nextOffset,true)}>{loading?'Loading…':'Load more records'}</button></div>}</> : <div className="waste-empty"><b>No matching evidence</b><span>Change the filters or date range to include more records.</span></div>}</section></section>;
}

function AdminAuditPage() {
  const [filters,setFilters]=useState({}); const [events,setEvents]=useState([]); const [loading,setLoading]=useState(true); const [error,setError]=useState(''); const [before,setBefore]=useState(null);
  async function load(reset=true, selectedFilters=filters) { setLoading(true); setError(''); try { const params=new URLSearchParams({limit:'50',...Object.fromEntries(Object.entries(selectedFilters).filter(([,value])=>value))}); if(!reset&&before) params.set('before',before); const result=await apiGet(`/api/v1/admin/audit-log?${params}`); const incoming=result.data.events||[]; setEvents((current)=>reset?incoming:[...current,...incoming]); setBefore(incoming.length?String(incoming.at(-1).id):null); } catch(caught){setError(caught.message)} finally{setLoading(false)} }
  useEffect(()=>{load(true)},[]);
  return <section className="insight-page"><div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / ACCOUNTABILITY</div><h1>Audit activity<span className="title-period">.</span></h1><p>Review recorded account, approval, download and material-flow actions.</p></div><span className="record-label">DETAILS REDACTED · IST</span></div>{error&&<div className="overview-error"><span>{error}</span><button className="text-button" onClick={()=>load(true)}>Retry</button></div>}<section className="statutory-admin-section"><form className="insight-filters audit-filters" onSubmit={(event)=>{event.preventDefault();load(true,filters)}}><label className="profile-field"><span>From (IST)</span><input type="date" value={filters.dateFrom||''} onChange={(event)=>setFilters({...filters,dateFrom:event.target.value})}/></label><label className="profile-field"><span>To (IST)</span><input type="date" value={filters.dateTo||''} onChange={(event)=>setFilters({...filters,dateTo:event.target.value})}/></label><label className="profile-field"><span>Event type</span><input maxLength="80" value={filters.type||''} onChange={(event)=>setFilters({...filters,type:event.target.value})} placeholder="e.g. pickup.reviewed"/></label><div className="insight-filter-actions"><button className="button button-green">Apply filters</button><button type="button" className="button button-outline" onClick={()=>{setFilters({});load(true,{})}}>Clear</button></div></form></section><section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">LATEST EVENTS</span><h2>Administrative record</h2></div><span className="status-pill status-active">{events.length} events</span></div>{loading&&events.length===0?<div className="waste-empty">Loading audit events…</div>:events.length?<div className="waste-table-wrap audit-mobile-wrap"><table className="client-table audit-mobile-table"><thead><tr><th>TIME (IST)</th><th>EVENT</th><th>ACTOR</th><th>TARGET</th><th>REDACTED DETAILS</th><th>REQUEST</th></tr></thead><tbody>{events.map((event)=><tr key={event.id}><td data-label="Time (IST)">{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(event.created_at))}</td><td data-label="Event"><b>{event.event_type}</b><small className="table-subline">#{event.id}</small></td><td data-label="Actor">{event.actor_name||`User #${event.actor_user_id}`}</td><td data-label="Target">{event.target_name|| (event.target_user_id?`User #${event.target_user_id}`:'—')}</td><td data-label="Redacted details"><code className="audit-detail">{JSON.stringify(event.details||{})}</code></td><td data-label="Request">{event.request_id}</td></tr>)}</tbody></table>{before&&<div className="audit-load-more"><button className="button button-outline" disabled={loading} onClick={()=>load(false)}>{loading?'Loading…':'Load older events'}</button></div>}</div>:<div className="waste-empty">No audit events match this filter.</div>}</section></section>;
}

function AdminMrfPage({ supervisor = false, onSupervisorData } = {}) {
  const [data, setData] = useState({ facilities: [], categories: [], inventory: [], movements: [], eligiblePickups: [], operations: [], qualityAssessments: [], recyclerReceipts: [], qualitySources: [], pendingRecyclerDispatches: [] });
  const [facility, setFacility] = useState({ facilityName: '', address: '' });
  const [dispatch, setDispatch] = useState({ facilityId: '' });
  const [preReject, setPreReject] = useState({ pickupId: '', categoryId: '', quantityKg: '', destination: 'return_to_source', counterparty: '', recipientAddress: '', weighbridgeSlipNumber: '', reason: '' });
  const [postReject, setPostReject] = useState({ categoryId: '', quantityKg: '', destination: 'authorized_disposal', counterparty: '', recipientAddress: '', weighbridgeSlipNumber: '', reason: '' });
  const [processing, setProcessing] = useState({ inputCategoryId: '', outputCategoryId: '', inputKg: '', recoveredKg: '', lossKg: '', counterparty: '', referenceNumber: '', remarks: '' });
  const [correction, setCorrection] = useState({ operationId: '', reason: '' });
  const [quality, setQuality] = useState({ sourceMovementId: '', grade: 'A', sampledKg: '', contaminatedKg: '0', moisturePercent: '', sampleMethod: '', findings: '' });
  const [recycler, setRecycler] = useState({ dispatchMovementId: '', recyclerName: '', recyclerAuthorization: '', receiptReference: '', receivedOn: '', receivedKg: '', varianceReason: '', remarks: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  async function load() {
    setError('');
    try {
      const result = await apiGet('/api/v1/admin/mrf'); setData(result.data);
      if (supervisor) {
        setDispatch((current) => ({ ...current, facilityId: result.data.facilities.some((item) => item.status === 'active' && String(item.id) === current.facilityId) ? current.facilityId : String(result.data.facilities.find((item) => item.status === 'active')?.id || '') }));
        onSupervisorData?.(result.data);
      }
    }
    catch (caught) { setError(caught.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function createFacility(event) {
    event.preventDefault(); setBusy(true); setFlash(null);
    try { const result = await apiMutate('/api/v1/admin/mrf/facilities', 'POST', facility); setFacility({ facilityName: '', address: '' }); setFlash({ type: 'success', text: result.message }); await load(); }
    catch (caught) { setFlash({ type: 'error', text: caught.message }); }
    finally { setBusy(false); }
  }
  async function receive(pickupId, bagCodes) {
    if (!dispatch.facilityId) { setFlash({ type: 'error', text: 'Create or select an active MRF facility first.' }); return; }
    setBusy(true); setFlash(null);
    try { const result = await apiMutate(`/api/v1/admin/mrf/receipts/${pickupId}`, 'POST', { bagCodes, facilityId: Number(dispatch.facilityId) }); setFlash({ type: 'success', text: result.message }); await load(); }
    catch (caught) { setFlash({ type: 'error', text: caught.message }); }
    finally { setBusy(false); }
  }
  async function submitMrfOperation(event, path, body, reset) {
    event.preventDefault(); setBusy(true); setFlash(null);
    try { const result=await apiMutate(`/api/v1/admin/mrf/${path}`,'POST',body); reset(); setFlash({type:'success',text:result.message}); await load(); }
    catch(caught){setFlash({type:'error',text:caught.message});}
    finally{setBusy(false);}
  }
  async function submitQuality(event) {
    event.preventDefault(); setBusy(true); setFlash(null);
    try { const result = await apiMutate('/api/v1/admin/mrf/quality-assessments', 'POST', { ...quality, sourceMovementId: Number(quality.sourceMovementId), moisturePercent: quality.moisturePercent === '' ? null : Number(quality.moisturePercent) }); setFlash({ type: 'success', text: result.message }); setQuality({ sourceMovementId: '', grade: 'A', sampledKg: '', contaminatedKg: '0', moisturePercent: '', sampleMethod: '', findings: '' }); await load(); }
    catch (caught) { setFlash({ type: 'error', text: caught.message }); }
    finally { setBusy(false); }
  }
  async function submitRecyclerReceipt(event) {
    event.preventDefault(); setBusy(true); setFlash(null);
    try { const result = await apiMutate('/api/v1/admin/mrf/recycler-receipts', 'POST', { ...recycler, dispatchMovementId: Number(recycler.dispatchMovementId), receivedKg: String(recycler.receivedKg) }); setFlash({ type: 'success', text: result.message }); setRecycler({ dispatchMovementId: '', recyclerName: '', recyclerAuthorization: '', receiptReference: '', receivedOn: '', receivedKg: '', varianceReason: '', remarks: '' }); await load(); }
    catch (caught) { setFlash({ type: 'error', text: caught.message }); }
    finally { setBusy(false); }
  }
  async function uploadMrfEvidence(entityType, entityId, event) {
    const file = event.target.files?.[0]; if (!file) return;
    try {
      const token = await getCsrfToken();
      const metadata = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ entityType, originalName: file.name, documentType: entityType === 'mrf_quality_assessment' ? 'quality_support' : 'recycler_receipt' }))));
      const response = await fetch(`/api/v1/admin/mrf/evidence/${entityType}/${entityId}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type, 'X-CSRF-Token': token, 'X-Document-Metadata': metadata }, body: await file.arrayBuffer() });
      const body = await response.json(); if (!response.ok) throw new Error(body.error?.message || 'Evidence upload failed.');
      setFlash({ type: 'success', text: body.message }); await load();
    } catch (caught) { setFlash({ type: 'error', text: caught.message }); }
    finally { event.target.value = ''; }
  }
  const facilitySelected = data.facilities.some((item) => String(item.id) === dispatch.facilityId);
  const activeCategories = data.categories;
  const operationOptions = data.operations.filter((item) => ['receipt', 'dispatch', 'processing', 'rejection_post_acceptance'].includes(item.transactionType) && !item.corrected);
  const inboundMovements = data.qualitySources;
  const unreconciledDispatches = data.pendingRecyclerDispatches;
  const selectedDispatch = unreconciledDispatches.find(row => String(row.id) === recycler.dispatchMovementId);
  function chooseDispatch(event) {
    const id = event.target.value;
    const selected = unreconciledDispatches.find(row => String(row.id) === id);
    setRecycler({ ...recycler, dispatchMovementId:id, recyclerName:selected?.counterparty || '', recyclerAuthorization:selected?.pcbNumber || '' });
  }
  return <section className="mrf-page">
    <div className="page-title-row"><div><div className="eyebrow">{supervisor ? 'SUPERVISOR / ASSIGNED FACILITY OPERATIONS' : 'ADMINISTRATION / MATERIAL RECOVERY'}</div><h1>{supervisor ? 'Facility MRF operations' : 'MRF inventory'}<span className="title-period">.</span></h1><p>{supervisor ? 'Record material movements only for facilities and clients assigned by an administrator.' : 'Record confirmed collection receipts, monitor material balances and trace dispatches to their source lots.'}</p></div><span className="record-label">APPEND-ONLY LEDGER · KG</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}
    {error && <div className="overview-error"><span>{error} Check /ready for pending database updates.</span><button className="text-button" onClick={load}>Retry</button></div>}
    <div className="mrf-grid">
      <section className="statutory-admin-section"><span className="eyebrow">{supervisor ? 'AUTHORIZED FACILITY SCOPE' : 'FACILITY REGISTER'}</span><h2>{supervisor ? 'Assigned facilities' : 'MRF facilities'}</h2>{!supervisor && <form className="mrf-form" onSubmit={createFacility}><label className="profile-field"><span>Facility name</span><input required minLength="2" maxLength="190" value={facility.facilityName} onChange={(event) => setFacility({ ...facility, facilityName: event.target.value })}/></label><label className="profile-field"><span>Address <small>Optional</small></span><input maxLength="500" value={facility.address} onChange={(event) => setFacility({ ...facility, address: event.target.value })}/></label><button className="button button-green" disabled={busy}>{busy ? 'Saving…' : 'Add facility'}</button></form>}
        {data.facilities.length > 0 && <label className="profile-field mrf-facility-select"><span>{supervisor ? 'Facility for this operation' : 'Active facility for receipts and dispatch'}</span><select value={dispatch.facilityId} onChange={(event) => setDispatch({ ...dispatch, facilityId: event.target.value })}><option value="">Choose a facility</option>{data.facilities.filter((item) => item.status === 'active').map((item) => <option key={item.id} value={item.id}>{item.facilityName}</option>)}</select></label>}
        {data.facilities.length === 0 && <div className="waste-empty"><b>{supervisor ? 'No facilities assigned' : 'No MRF facilities yet'}</b><span>{supervisor ? 'Ask an administrator to assign an active facility and the MRF operations section.' : 'Add a facility before receiving or dispatching stock.'}</span></div>}
      </section>
      <DispatchRegister key={dispatch.facilityId} facilityId={dispatch.facilityId} categories={data.categories} supervisor={supervisor} onSaved={load}/>
    </div>
    <section className="mrf-operation-grid">
      <article className="statutory-admin-section">
        <span className="eyebrow">PICKUP VARIANCE</span><h2>Record rejection before receipt</h2>
        <p className="mrf-intro">Log the rejected portion of a client-confirmed pickup before accepting the remaining weight into stock.</p>
        {!data.eligiblePickups.length ? <div className="waste-empty">No confirmed pickups are ready for rejection review.</div> : <form className="mrf-form" onSubmit={(event) => submitMrfOperation(event, 'rejections/pre-acceptance', { ...preReject, facilityId: Number(dispatch.facilityId), pickupId: Number(preReject.pickupId), categoryId: Number(preReject.categoryId) }, () => setPreReject({ pickupId: '', categoryId: '', quantityKg: '', destination: 'return_to_source', counterparty: '', recipientAddress: '', weighbridgeSlipNumber: '', reason: '' }))}>
          <label className="profile-field"><span>Pickup</span><select required value={preReject.pickupId} onChange={(event) => setPreReject({ ...preReject, pickupId: event.target.value })}><option value="">Choose a pickup</option>{data.eligiblePickups.map((item) => <option key={item.id} value={item.id}>#{item.id} · {item.clientName}</option>)}</select></label>
          <label className="profile-field"><span>Waste stream</span><select required value={preReject.categoryId} onChange={(event) => setPreReject({ ...preReject, categoryId: event.target.value })}><option value="">Choose a stream</option>{activeCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="profile-field"><span>Rejected quantity (kg)</span><input required type="number" min="0.001" step="0.001" value={preReject.quantityKg} onChange={(event) => setPreReject({ ...preReject, quantityKg: event.target.value })}/></label>
          <label className="profile-field"><span>Destination</span><select value={preReject.destination} onChange={(event) => setPreReject({ ...preReject, destination: event.target.value })}><option value="return_to_source">Return to source</option><option value="transfer_elsewhere">Transfer elsewhere</option><option value="authorized_disposal">Authorized disposal</option></select></label>
          <label className="profile-field"><span>Recipient / agency <small>Optional</small></span><input maxLength="190" value={preReject.counterparty} onChange={(event) => setPreReject({ ...preReject, counterparty: event.target.value })}/></label>
          <label className="profile-field"><span>Weighbridge slip <small>Optional</small></span><input maxLength="120" value={preReject.weighbridgeSlipNumber} onChange={(event) => setPreReject({ ...preReject, weighbridgeSlipNumber: event.target.value })}/></label>
          <label className="profile-field mrf-wide"><span>Reason</span><textarea required minLength="3" maxLength="1000" rows="2" value={preReject.reason} onChange={(event) => setPreReject({ ...preReject, reason: event.target.value })}/></label>
          <button className="button button-green" disabled={busy || !facilitySelected || !preReject.pickupId}>{busy ? 'Saving…' : 'Record pre-acceptance rejection'}</button>
        </form>}
      </article>
      <article className="statutory-admin-section">
        <span className="eyebrow">INVENTORY ADJUSTMENT</span><h2>Record post-acceptance rejection</h2>
        <p className="mrf-intro">This removes available stock and records the destination and reason. Already allocated stock cannot be rejected.</p>
        <form className="mrf-form" onSubmit={(event) => submitMrfOperation(event, 'rejections/post-acceptance', { ...postReject, facilityId: Number(dispatch.facilityId), categoryId: Number(postReject.categoryId) }, () => setPostReject({ categoryId: '', quantityKg: '', destination: 'authorized_disposal', counterparty: '', recipientAddress: '', weighbridgeSlipNumber: '', reason: '' }))}>
          <label className="profile-field"><span>Waste stream</span><select required value={postReject.categoryId} onChange={(event) => setPostReject({ ...postReject, categoryId: event.target.value })}><option value="">Choose a stream</option>{activeCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="profile-field"><span>Rejected quantity (kg)</span><input required type="number" min="0.001" step="0.001" value={postReject.quantityKg} onChange={(event) => setPostReject({ ...postReject, quantityKg: event.target.value })}/></label>
          <label className="profile-field"><span>Destination</span><select value={postReject.destination} onChange={(event) => setPostReject({ ...postReject, destination: event.target.value })}><option value="return_to_source">Return to source</option><option value="transfer_elsewhere">Transfer elsewhere</option><option value="authorized_disposal">Authorized disposal</option></select></label>
          <label className="profile-field"><span>Recipient / agency</span><input required maxLength="190" value={postReject.counterparty} onChange={(event) => setPostReject({ ...postReject, counterparty: event.target.value })}/></label>
          <label className="profile-field"><span>Weighbridge slip <small>Optional</small></span><input maxLength="120" value={postReject.weighbridgeSlipNumber} onChange={(event) => setPostReject({ ...postReject, weighbridgeSlipNumber: event.target.value })}/></label>
          <label className="profile-field mrf-wide"><span>Reason</span><textarea required minLength="3" maxLength="1000" rows="2" value={postReject.reason} onChange={(event) => setPostReject({ ...postReject, reason: event.target.value })}/></label>
          <button className="button button-green" disabled={busy || !facilitySelected}>{busy ? 'Saving…' : 'Record stock rejection'}</button>
        </form>
      </article>
      <article className="statutory-admin-section">
        <span className="eyebrow">MATERIAL RECOVERY</span><h2>Record processing</h2>
        <p className="mrf-intro">Input must balance exactly to recovered material plus process loss. Recovered output becomes a new stock lot.</p>
        <form className="mrf-form" onSubmit={(event) => submitMrfOperation(event, 'processing', { ...processing, facilityId: Number(dispatch.facilityId), inputCategoryId: Number(processing.inputCategoryId), outputCategoryId: Number(processing.outputCategoryId) }, () => setProcessing({ inputCategoryId: '', outputCategoryId: '', inputKg: '', recoveredKg: '', lossKg: '', counterparty: '', referenceNumber: '', remarks: '' }))}>
          <label className="profile-field"><span>Input stream</span><select required value={processing.inputCategoryId} onChange={(event) => setProcessing({ ...processing, inputCategoryId: event.target.value })}><option value="">Choose input</option>{activeCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="profile-field"><span>Recovered output stream</span><select required value={processing.outputCategoryId} onChange={(event) => setProcessing({ ...processing, outputCategoryId: event.target.value })}><option value="">Choose output</option>{activeCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="profile-field"><span>Input (kg)</span><input required type="number" min="0.001" step="0.001" value={processing.inputKg} onChange={(event) => setProcessing({ ...processing, inputKg: event.target.value })}/></label>
          <label className="profile-field"><span>Recovered (kg)</span><input required type="number" min="0" step="0.001" value={processing.recoveredKg} onChange={(event) => setProcessing({ ...processing, recoveredKg: event.target.value })}/></label>
          <label className="profile-field"><span>Process loss (kg)</span><input required type="number" min="0" step="0.001" value={processing.lossKg} onChange={(event) => setProcessing({ ...processing, lossKg: event.target.value })}/></label>
          <label className="profile-field"><span>Reference <small>Optional</small></span><input maxLength="120" value={processing.referenceNumber} onChange={(event) => setProcessing({ ...processing, referenceNumber: event.target.value })}/></label>
          <label className="profile-field mrf-wide"><span>Remarks <small>Optional</small></span><textarea rows="2" maxLength="1000" value={processing.remarks} onChange={(event) => setProcessing({ ...processing, remarks: event.target.value })}/></label>
          <button className="button button-green" disabled={busy || !facilitySelected}>{busy ? 'Saving…' : 'Record processing'}</button>
        </form>
      </article>
      <article className="statutory-admin-section">
        <span className="eyebrow">APPEND-ONLY CONTROL</span><h2>Correct a ledger operation</h2>
        <p className="mrf-intro">Corrections append compensating movements. Original records remain visible; allocated source lots must be corrected downstream first.</p>
        {!operationOptions.length ? <div className="waste-empty">No uncorrected stock operation is available to reverse.</div> : <form className="mrf-form" onSubmit={(event) => submitMrfOperation(event, `operations/${correction.operationId}/corrections`, { reason: correction.reason }, () => setCorrection({ operationId: '', reason: '' }))}>
          <label className="profile-field mrf-wide"><span>Operation to correct</span><select required value={correction.operationId} onChange={(event) => setCorrection({ ...correction, operationId: event.target.value })}><option value="">Choose an operation</option>{operationOptions.map((item) => <option key={item.id} value={item.id}>#{item.id} · {item.transactionType.replaceAll('_',' ')} · {item.facilityName} · {item.categoryName || 'Multiple streams'}</option>)}</select></label>
          <label className="profile-field mrf-wide"><span>Correction reason</span><textarea required minLength="3" maxLength="1000" rows="2" value={correction.reason} onChange={(event) => setCorrection({ ...correction, reason: event.target.value })}/></label>
          <button className="button button-outline" disabled={busy || !correction.operationId}>{busy ? 'Saving…' : 'Append correction'}</button>
        </form>}
      </article>
    </section>
    <section className="mrf-operation-grid mrf-quality-grid">
      <article className="statutory-admin-section"><span className="eyebrow">MATERIAL QUALITY</span><h2>Assess an inbound lot</h2><p className="mrf-intro">Quality checks are append-only and do not change inventory weight. Attach a lab report, inspection sheet or photo as private evidence.</p>
        {!inboundMovements.length ? <div className="waste-empty">No inbound stock movements are available to assess.</div> : <form className="mrf-form" onSubmit={submitQuality}>
          <label className="profile-field mrf-wide"><span>Source movement</span><select required value={quality.sourceMovementId} onChange={(event) => setQuality({ ...quality, sourceMovementId: event.target.value })}><option value="">Choose an inbound stock lot</option>{inboundMovements.map((item) => <option key={item.id} value={item.id}>#{item.id} · {item.facilityName} · {item.categoryName} · {item.quantityKg} kg</option>)}</select></label>
          <label className="profile-field"><span>Quality grade</span><select value={quality.grade} onChange={(event) => setQuality({ ...quality, grade: event.target.value })}><option value="A">A · clean / high quality</option><option value="B">B · usable with minor sorting</option><option value="C">C · requires additional sorting</option><option value="nonconforming">Nonconforming</option></select></label>
          <label className="profile-field"><span>Sample size (kg)</span><input required type="number" min="0.001" step="0.001" value={quality.sampledKg} onChange={(event) => setQuality({ ...quality, sampledKg: event.target.value })}/></label>
          <label className="profile-field"><span>Contaminated quantity (kg)</span><input type="number" min="0" step="0.001" value={quality.contaminatedKg} onChange={(event) => setQuality({ ...quality, contaminatedKg: event.target.value })}/></label>
          <label className="profile-field"><span>Moisture (%) <small>Optional</small></span><input type="number" min="0" max="100" step="0.01" value={quality.moisturePercent} onChange={(event) => setQuality({ ...quality, moisturePercent: event.target.value })}/></label>
          <label className="profile-field"><span>Sampling method <small>Optional</small></span><input maxLength="120" value={quality.sampleMethod} onChange={(event) => setQuality({ ...quality, sampleMethod: event.target.value })}/></label>
          <label className="profile-field mrf-wide"><span>Findings / contaminants</span><textarea rows="2" maxLength="1000" value={quality.findings} onChange={(event) => setQuality({ ...quality, findings: event.target.value })}/></label>
          <button className="button button-green" disabled={busy}>{busy ? 'Saving…' : 'Record quality assessment'}</button>
        </form>}
      </article>
      <article className="statutory-admin-section"><span className="eyebrow">RECYCLER HANDOVER</span><h2>Confirm received dispatch</h2><p className="mrf-intro">Record the recycler’s receipt reference and actual received weight. Weight differences require an explanation and never rewrite the stock ledger.</p>
        {!unreconciledDispatches.length ? <div className="waste-empty">No dispatches are waiting for recycler confirmation.</div> : <form className="mrf-form" onSubmit={submitRecyclerReceipt}>
          <label className="profile-field mrf-wide"><span>Dispatch</span><select required value={recycler.dispatchMovementId} onChange={chooseDispatch}><option value="">Choose a dispatch</option>{unreconciledDispatches.map((item) => <option key={item.id} value={item.id}>#{item.id} · {item.facilityName} · {item.categoryName} · {item.quantityKg} kg to {item.counterparty || 'recipient'}</option>)}</select></label>
          <label className="profile-field"><span>Recycler name</span><input required minLength="2" maxLength="190" readOnly={Boolean(selectedDispatch?.pcbNumber)} value={recycler.recyclerName} onChange={(event) => setRecycler({ ...recycler, recyclerName: event.target.value })}/></label>
          <label className="profile-field"><span>Recycler authorization {!selectedDispatch?.pcbNumber && <small>Optional for legacy loads</small>}</span><input maxLength="190" readOnly={Boolean(selectedDispatch?.pcbNumber)} value={recycler.recyclerAuthorization} onChange={(event) => setRecycler({ ...recycler, recyclerAuthorization: event.target.value })}/></label>
          <label className="profile-field"><span>Receipt reference</span><input required minLength="2" maxLength="120" value={recycler.receiptReference} onChange={(event) => setRecycler({ ...recycler, receiptReference: event.target.value })}/></label>
          <label className="profile-field"><span>Received date</span><input required type="date" value={recycler.receivedOn} onChange={(event) => setRecycler({ ...recycler, receivedOn: event.target.value })}/></label>
          <label className="profile-field"><span>Received weight (kg)</span><input required type="number" min="0" step="0.001" value={recycler.receivedKg} onChange={(event) => setRecycler({ ...recycler, receivedKg: event.target.value })}/></label>
          <label className="profile-field mrf-wide"><span>Reason for weight difference <small>Required when received weight differs from dispatch</small></span><textarea rows="2" maxLength="1000" value={recycler.varianceReason} onChange={(event) => setRecycler({ ...recycler, varianceReason: event.target.value })}/></label>
          <label className="profile-field mrf-wide"><span>Remarks <small>Optional</small></span><textarea rows="2" maxLength="1000" value={recycler.remarks} onChange={(event) => setRecycler({ ...recycler, remarks: event.target.value })}/></label>
          <button className="button button-green" disabled={busy}>{busy ? 'Saving…' : 'Record recycler receipt'}</button>
        </form>}
      </article>
    </section>
    <section className="statutory-admin-section mrf-section"><div className="waste-toolbar"><div><span className="eyebrow">LATEST 100 ASSESSMENTS</span><h2>Material quality register</h2><p>Assessment files remain private and are available to administrators only.</p></div><span className="status-pill">{data.qualityAssessments.length} assessments</span></div>{data.qualityAssessments.length ? <div className="statutory-list">{data.qualityAssessments.map((item)=><article className="statutory-card" key={item.id}><div className="statutory-card-main"><div><span className="eyebrow">ASSESSMENT #{item.id} · MOVEMENT #{item.sourceMovementId} · {item.facilityName}</span><h3>{item.categoryName} · Grade {item.grade}</h3><p>Sample {item.sampledKg} kg · contaminated {item.contaminatedKg} kg{item.moisturePercent != null ? ` · moisture ${item.moisturePercent}%` : ''} · {item.assessedBy}</p>{item.sampleMethod&&<p>Method: {item.sampleMethod}</p>}{item.findings&&<p>{item.findings}</p>}{item.files.map((file)=><p key={file.id}><a className="text-link" href={file.url}>{file.originalName} ↗</a></p>)}</div></div><label className="profile-field"><span>Add private evidence</span><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event)=>uploadMrfEvidence('mrf_quality_assessment',item.id,event)}/></label></article>)}</div> : <div className="waste-empty">No quality assessments recorded.</div>}</section>
    <section className="statutory-admin-section mrf-section"><div className="waste-toolbar"><div><span className="eyebrow">LATEST 100 RECEIPTS</span><h2>Recycler receipt register</h2><p>Compare receiving weights with the original dispatch and retain its supporting document.</p></div><span className="status-pill">{data.recyclerReceipts.length} receipts</span></div>{data.recyclerReceipts.length ? <div className="statutory-list">{data.recyclerReceipts.map((item)=><article className="statutory-card" key={item.id}><div className="statutory-card-main"><div><span className="eyebrow">RECEIPT #{item.id} · DISPATCH MOVEMENT #{item.dispatchMovementId} · {item.receivedOn}</span><h3>{item.recyclerName}</h3><p>Dispatched {item.dispatchedKg} kg · received {item.receivedKg} kg · variance {item.varianceKg} kg · {item.receiptReference}</p>{item.recyclerAuthorization&&<p>Authorization: {item.recyclerAuthorization}</p>}{item.varianceReason&&<p>Variance reason: {item.varianceReason}</p>}{item.remarks&&<p>{item.remarks}</p>}{item.files.map((file)=><p key={file.id}><a className="text-link" href={file.url}>{file.originalName} ↗</a></p>)}</div></div><label className="profile-field"><span>Add private receipt evidence</span><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event)=>uploadMrfEvidence('mrf_recycler_receipt',item.id,event)}/></label></article>)}</div> : <div className="waste-empty">No recycler receipts recorded.</div>}</section>
    <section className="statutory-admin-section mrf-section"><div className="waste-toolbar"><div><span className="eyebrow">CURRENT BALANCES</span><h2>On-hand inventory</h2></div><span className="status-pill status-active">{data.inventory.length} stock lines</span></div>{loading ? <div className="waste-empty">Loading inventory…</div> : data.inventory.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>FACILITY</th><th>WASTE STREAM</th><th>AVAILABLE</th></tr></thead><tbody>{data.inventory.map((item) => <tr key={`${item.facilityId}-${item.categoryId}`}><td>{item.facilityName}</td><td>{item.categoryName}</td><td><b>{Number(item.onHandKg).toLocaleString('en-IN',{minimumFractionDigits:3,maximumFractionDigits:3})} kg</b></td></tr>)}</tbody></table></div> : <div className="waste-empty"><b>No stock received</b><span>Completed, confirmed pickups appear below for receipt.</span></div>}</section>
    <section className="statutory-admin-section mrf-section"><div className="waste-toolbar"><div><span className="eyebrow">CONFIRMED COLLECTIONS</span><h2>Ready for facility receipt</h2><p>Only pickups with accepted review, client confirmation and uploaded evidence are eligible.</p></div><span className="status-pill status-active">{data.eligiblePickups.length} pickups</span></div>{data.eligiblePickups.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>PICKUP</th><th>CLIENT</th><th>STREAMS</th><th>COLLECTED</th><th>ACTION</th></tr></thead><tbody>{data.eligiblePickups.map((item) => <tr key={item.id}><td>#{item.id}</td><td>{item.clientName}</td><td>{item.streamCount}</td><td>{Number(item.collectedKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</td><td><ReceiveBags item={item} disabled={busy || !dispatch.facilityId} receive={receive}/></td></tr>)}</tbody></table></div> : <div className="waste-empty"><b>No confirmed pickups awaiting receipt</b><span>A pickup is listed here once its full evidence and client confirmation workflow is complete.</span></div>}</section>
    <section className="statutory-admin-section mrf-section"><div className="waste-toolbar"><div><span className="eyebrow">LATEST 100 ENTRIES</span><h2>Inventory movement history</h2><p>Receipts, processing, rejections, dispatches and corrections are signed stock movements.</p></div><span className="status-pill">{data.movements.length} movements</span></div>{data.movements.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>DATE</th><th>FACILITY / STREAM</th><th>MOVEMENT</th><th>QUANTITY</th><th>REFERENCE</th><th>RECORDED BY</th></tr></thead><tbody>{data.movements.map((item) => <tr key={item.id}><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(item.createdAt))}</td><td>{item.facilityName}<small className="table-subline">{item.categoryName}</small></td><td>{item.movementType.replaceAll('_',' ')} · {item.stockEffect || (['receipt','adjustment_in','processing_in'].includes(item.movementType)?'in':'out')}{item.pickupId && <small className="table-subline">Pickup #{item.pickupId}</small>}</td><td>{Number(item.quantityKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</td><td>{item.counterparty || '—'}{item.referenceNumber && <small className="table-subline">{item.referenceNumber}</small>}</td><td>{item.createdBy}</td></tr>)}</tbody></table></div> : <div className="waste-empty">No ledger movements yet.</div>}</section>
    <section className="statutory-admin-section mrf-section"><div className="waste-toolbar"><div><span className="eyebrow">LATEST 100 OPERATIONS</span><h2>MRF transaction register</h2><p>Operation records include pre-acceptance rejections, which do not create a stock movement.</p></div><span className="status-pill">{data.operations.length} operations</span></div>{data.operations.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>DATE</th><th>OPERATION</th><th>FACILITY / STREAM</th><th>WEIGHT DETAIL</th><th>COUNTERPARTY / REASON</th><th>RECORDED BY</th></tr></thead><tbody>{data.operations.map((item)=><tr key={item.id}><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(item.createdAt))}</td><td>#{item.id}<small className="table-subline">{item.transactionType.replaceAll('_',' ')}{item.corrected?' · corrected':''}</small>{item.pickupId&&<small className="table-subline">Pickup #{item.pickupId}</small>}</td><td>{item.facilityName}<small className="table-subline">{item.categoryName||'Multiple streams'}{item.outputCategoryName?` → ${item.outputCategoryName}`:''}</small></td><td>{item.receivedKg!=null&&<>Received {Number(item.receivedKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg<br/></>}{item.acceptedKg!=null&&<>Accepted {Number(item.acceptedKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg<br/></>}{item.rejectedKg!=null&&<>Rejected {Number(item.rejectedKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg<br/></>}{item.processingInputKg!=null&&<>Input {Number(item.processingInputKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg · recovered {Number(item.recoveredKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg · loss {Number(item.lossKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</>}{item.correctsOperationId&&<span>Corrects operation #{item.correctsOperationId}</span>}</td><td>{item.counterparty||'—'}{item.rejectionDestination&&<small className="table-subline">{item.rejectionDestination.replaceAll('_',' ')}</small>}{item.reason&&<small className="table-subline">{item.reason}</small>}{item.remarks&&<small className="table-subline">{item.remarks}</small>}</td><td>{item.createdBy}</td></tr>)}</tbody></table></div>:<div className="waste-empty">No MRF operations recorded.</div>}</section>
  </section>;
}

function AdminDailyWasteLogsPage() {
  const [logs, setLogs] = useState([]);
  const [allPickups, setPickups] = useState([]);
  const [pickups, pickupFilter, filtered] = usePickupStatus(allPickups);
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
      const response = await apiMutate(`/api/v1/admin/pickups/${pickup.id}/review`, 'PATCH', { decision, revision: pickup.revision, remarks: assignments[pickup.id]?.reviewRemarks || '' });
      setFlash({ type: 'success', text: response.message }); await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusyPickupId(null); }
  }
  return <section className="waste-page admin-waste-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / FORM 3</div><h1>Daily waste records<span className="title-period">.</span></h1><p>Measured generation entries reported by clients. Values remain separate from Form 2 estimates.</p></div><span className="record-label">LATEST 50 RECORDS</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}
    {error && <Flash flash={{ type: 'error', text: error }}/>}
    <section className="pickup-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">COLLECTION OPERATIONS</span><h2>Pickup requests</h2><p>Requests are tied to measured source records. Assign an active driver, vehicle and time.</p></div><span className="status-pill status-active">{pickups.length} {pickups.length === 1 ? 'request' : 'requests'}</span></div>
      {pickupError && <><Flash flash={{ type: 'error', text: pickupError }}/><p className="pickup-driver-note">Pickup scheduling and live tracking are temporarily unavailable. Check <code>/ready</code> for a missing schema update, then refresh this page.</p></>}
    {allPickups.length > 0 && pickupFilter}
      {loading ? <div className="waste-empty">Loading pickup queue…</div> : pickups.length ? <div className="pickup-admin-list">{pickups.map((pickup) => <article className="pickup-admin-card" key={pickup.id}><div className="pickup-admin-heading"><div><span className="eyebrow">PICKUP #{pickup.id} · {pickup.clientName}</span><h3>{pickup.allocations.reduce((sum, row) => sum + Number(row.requestedWeightKg), 0).toLocaleString('en-IN',{maximumFractionDigits:3})} kg requested</h3></div><span className={`status-pill ${pickup.status === 'assigned' || pickup.status === 'completed' ? 'status-active' : ''}`}>{pickup.status.replaceAll('_', ' ')}</span></div><PickupTimeline id={pickup.id}/><div className="pickup-source-chips">{pickup.allocations.map((row) => <span key={row.dailyLogId}>{row.categoryName} · {Number(row.requestedWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</span>)}</div>{pickup.status === 'requested' ? <form className="pickup-assignment-form" onSubmit={(event) => assignPickup(event, pickup)}><label className="profile-field"><span>Delivery staff <b>*</b><small>{drivers.length} active account{drivers.length === 1 ? '' : 's'}</small></span><select required value={assignments[pickup.id]?.driverUserId || ''} onChange={(event) => setAssignments((current) => ({ ...current, [pickup.id]: { ...current[pickup.id], driverUserId: event.target.value } }))}><option value="">Choose delivery staff</option>{drivers.map((driver) => <option value={driver.id} key={driver.id}>{driver.name} · {driver.email}</option>)}</select></label><label className="profile-field"><span>Vehicle number <b>*</b></span><input required minLength="2" maxLength="32" value={assignments[pickup.id]?.vehicleNumber || ''} onChange={(event) => setAssignments((current) => ({ ...current, [pickup.id]: { ...current[pickup.id], vehicleNumber: event.target.value } }))}/></label><label className="profile-field"><span>Scheduled time <b>*</b></span><input required type="datetime-local" value={assignments[pickup.id]?.scheduledAt || ''} onChange={(event) => setAssignments((current) => ({ ...current, [pickup.id]: { ...current[pickup.id], scheduledAt: event.target.value } }))}/></label><button className="button button-green" disabled={busyPickupId === pickup.id || !drivers.length}>{busyPickupId === pickup.id ? 'Assigning…' : 'Assign pickup'} <Icon name="check" size={14}/></button></form> : <div className="pickup-assigned-summary"><b>{pickup.driverName || 'Driver assigned'}</b><span>{pickup.vehicleNumber || 'Vehicle pending'} · {pickup.scheduledAt ? new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(pickup.scheduledAt)) : 'Schedule pending'}</span></div>}{pickup.submission && <><div className="pickup-submission-review"><b>Driver report · {Number(pickup.submission.actualWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</b><span>Location check: {pickup.submission.gpsCheck.replaceAll('_', ' ')} · ±{Number(pickup.submission.gpsAccuracyM).toFixed(0)} m</span><span>Photo: {pickup.photoUploaded && pickup.submission.reviewStatus !== 'correction_requested' ? <PickupPhoto id={pickup.id} submitted/> : pickup.submission.photoStatus.replaceAll('_', ' ')} · Client confirmation: {pickup.submission.clientConfirmationStatus}</span>{pickup.submission.clientConfirmationRemarks && <small>Client follow-up: {pickup.submission.clientConfirmationRemarks}</small>}{pickup.submission.notes && <small>Driver note: {pickup.submission.notes}</small>}{pickup.submission.reviewRemarks && <small>Review note: {pickup.submission.reviewRemarks}</small>}</div>{['driver_picked','exception'].includes(pickup.status) && <form className="pickup-review-form" onSubmit={(event) => reviewPickup(event, pickup, 'reviewed')}><label className="profile-field"><span>Review note <small>Required for exceptions and corrections</small></span><textarea rows="2" maxLength="1000" value={assignments[pickup.id]?.reviewRemarks || ''} onChange={(event) => setAssignments((current) => ({ ...current, [pickup.id]: { ...current[pickup.id], reviewRemarks: event.target.value } }))}/></label><div><button className="button button-green" disabled={busyPickupId === pickup.id || pickup.submission.gpsCheck !== 'inside'}>{busyPickupId === pickup.id ? 'Saving review…' : 'Review evidence and reopen confirmation'}</button><button type="button" className="button button-outline" disabled={busyPickupId === pickup.id} onClick={(event) => reviewPickup(event, pickup, 'exception')}>Flag exception</button><button type="button" className="button button-outline" disabled={busyPickupId === pickup.id || !assignments[pickup.id]?.reviewRemarks?.trim()} onClick={event => reviewPickup(event,pickup,'correction')}>Request correction</button></div><small>Accepting an exact-weight, in-geofence report sends it to the client for receipt confirmation. A dispute returns it here for follow-up.</small></form>}</>}</article>)}</div> : filtered ? <div className="waste-empty">No requests match this status.</div> : <div className="waste-empty"><b>No pickup requests to schedule</b><span>Client requests will appear here when they allocate measured Form 3 records.</span></div>}
      {!loading && pickups.some((pickup) => pickup.status === 'requested') && !drivers.length && <div className="pickup-driver-note">No active delivery staff are available for assignment. <Link to="/admin/drivers">Create or activate a driver account →</Link></div>}
    </section>
    <div className="waste-toolbar measured-record-heading"><div><span className="eyebrow">MEASURED GENERATION</span><h2>Latest client records</h2><p>Read-only operational records submitted against approved waste streams.</p></div><span className="status-pill status-active">{logs.length} {logs.length === 1 ? 'record' : 'records'}</span></div>
    {loading ? <div className="waste-empty">Loading daily records…</div> : logs.length ? <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>DATE</th><th>CLIENT</th><th>WASTE STREAM</th><th>MEASURED</th><th>MOISTURE</th><th>NOTES</th><th>ADDITIONAL DATA</th></tr></thead><tbody>{logs.map((item) => <tr key={item.id}><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(`${String(item.measured_on).slice(0,10)}T00:00:00+05:30`))}</td><td><b>{item.client_name}</b><small className="table-subline">{item.email}</small></td><td>{item.category_name}</td><td>{Number(item.measuredWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg</td><td>{item.moisturePercent == null ? '—' : `${item.moisturePercent}%`}</td><td>{item.notes || '—'}</td><td>{Object.entries(item.customFields||{}).map(([key,value])=><small className="table-subline" key={key}>{key.replaceAll('_',' ')}: {String(value)}</small>)}</td></tr>)}</tbody></table></div> : <div className="waste-empty waste-empty-full"><b>No daily records submitted</b><span>Client Form 3 measurements will appear here after an approved waste stream is used.</span></div>}
  </section>;
}

function DriverPickupCard({ pickup, onSubmitted }) {
  const [bagCodes,setBagCodes] = useState([]);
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
  const [trackingStatus, setTrackingStatus] = useState(pickup.trackingStatus || 'not_started');
  const [trackingBusy, setTrackingBusy] = useState(false);
  const [trackingLastSent, setTrackingLastSent] = useState(null);
  const watchIdRef = useRef(null);
  const trackingTokenRef = useRef(null);
  const lastSentAtRef = useRef(0);
  function stopBrowserWatch() {
    if (watchIdRef.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchIdRef.current);
    watchIdRef.current = null;
    trackingTokenRef.current = null;
  }
  async function startLiveTracking() {
    setError('');
    if (!consent) { setError('Confirm the tracking notice before sharing pickup location.'); return; }
    if (!navigator.geolocation || !window.isSecureContext) { setError('Live location needs a location-enabled device and a secure HTTPS page (localhost is allowed for development).'); return; }
    setTrackingBusy(true);
    try {
      const started = await apiMutate(`/api/v1/driver/pickups/${pickup.id}/tracking/start`, 'POST', { consent: true });
      const { uploadToken, uploadUrl } = started.data;
      stopBrowserWatch();
      trackingTokenRef.current = uploadToken;
      lastSentAtRef.current = 0;
      setTrackingStatus('active');
      watchIdRef.current = navigator.geolocation.watchPosition(async ({ coords, timestamp }) => {
        const capturedAt = Number(timestamp) || Date.now();
        setLocation({ gpsLat: coords.latitude, gpsLng: coords.longitude, gpsAccuracyM: coords.accuracy, gpsCapturedAt: new Date(capturedAt).toISOString() });
        if (capturedAt - lastSentAtRef.current < 15_000 || !trackingTokenRef.current) return;
        lastSentAtRef.current = capturedAt;
        try {
          const response = await fetch(uploadUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SWM-Tracking-Token': trackingTokenRef.current },
            body: JSON.stringify({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy, speed: coords.speed, bearing: coords.heading, time: capturedAt }),
          });
          if (!response.ok) throw new Error('The tracking session expired. Start location sharing again.');
          setTrackingLastSent(new Date(capturedAt));
        } catch (caught) { setError(caught.message || 'Location could not be sent. Check your connection.'); }
      }, (caught) => setError(caught.code === 1 ? 'Location permission was denied. Allow location in your device settings.' : 'A live location update failed. Check device location and retry.'), { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 });
    } catch (caught) { setError(caught.message || 'Live tracking could not be started.'); }
    finally { setTrackingBusy(false); }
  }
  async function pauseLiveTracking() {
    setTrackingBusy(true); setError('');
    try {
      stopBrowserWatch();
      const response = await apiMutate(`/api/v1/driver/pickups/${pickup.id}/tracking/stop`, 'POST', {});
      setTrackingStatus(response.data.trackingStatus || 'paused');
    } catch (caught) { setError(caught.message || 'Location sharing could not be paused.'); }
    finally { setTrackingBusy(false); }
  }
  useEffect(() => () => stopBrowserWatch(), []);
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
      await apiUpload(`/api/v1/driver/pickups/${pickup.id}/photo${pickup.revision ? '?revision=' + pickup.revision : ''}`, photoFile);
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
        bagCodes, revision: pickup.revision,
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
    <PickupTimeline id={pickup.id}/><div className="pickup-source-chips">{pickup.allocations.map((row) => <span key={row.dailyLogId}>{row.categoryName} · {Number(row.requestedWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg requested</span>)}</div>
    <section className="driver-tracking-panel"><div><span className="eyebrow">PICKUP LOCATION SHARING</span><h3>{trackingStatus === 'active' ? 'Location sharing is on' : 'Share live pickup location'}</h3><p>This web page sends an update about every 15 seconds while open. The browser cannot guarantee updates after the screen locks or the page closes; continuous background tracking requires the installed mobile app.</p><label className="driver-location-consent"><input type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); if (!event.target.checked && trackingStatus === 'active') pauseLiveTracking(); }} disabled={trackingBusy}/><span>I consent to share location for this assigned pickup. I can pause sharing at any time.</span></label><div className="driver-location-actions"><button type="button" className={trackingStatus === 'active' ? 'button button-outline' : 'button button-green'} onClick={trackingStatus === 'active' ? pauseLiveTracking : startLiveTracking} disabled={trackingBusy || (!consent && trackingStatus !== 'active')}>{trackingBusy ? 'Updating…' : trackingStatus === 'active' ? 'Pause location sharing' : 'Start live location'}</button><span>{trackingLastSent ? `Last sent ${new Intl.DateTimeFormat('en-IN',{timeStyle:'short',timeZone:'Asia/Kolkata'}).format(trackingLastSent)} · India / IST` : trackingStatus === 'active' ? 'Active session · waiting for a fresh position' : trackingStatus === 'paused' ? 'Location sharing paused' : 'No location is shared until you start it'}</span></div></div></section>
    {!pickup.submitted && <BagIssue pickupId={pickup.id} count={pickup.bagCount}/>}
    {pickup.correction && <section className="bag-panel"><strong>Correction requested</strong><p>{pickup.correction}</p><p>Upload a new photo and confirm the current location and source weights. The earlier report remains in the timeline.</p></section>}
    {pickup.submitted ? <p className="driver-next-step">Collection details were submitted. Client confirmation remains pending; an administrator must review before the workflow can close.</p> : <form className="driver-submission-form" onSubmit={submit}>
      <BagScanner count={pickup.bagCount} codes={bagCodes} onChange={setBagCodes} disabled={busy}/>
      <div className="driver-measured-rows">{pickup.allocations.map((row) => <label className="profile-field" key={row.dailyLogId}><span>{row.categoryName} · source #{row.dailyLogId} <small>{Number(row.requestedWeightKg).toLocaleString('en-IN',{maximumFractionDigits:3})} kg requested</small></span><div className="unit-input"><input required type="number" min="0" max={row.requestedWeightKg} step="0.001" value={weights[row.dailyLogId]} onChange={(event) => setWeights((current) => ({ ...current, [row.dailyLogId]: event.target.value }))} placeholder="Actual collected weight" disabled={busy}/><i>kg</i></div></label>)}</div>
      <div className="profile-fields driver-evidence-fields"><label className="profile-field"><span>Moisture content <small>Optional</small></span><div className="unit-input"><input type="number" min="0" max="100" step="0.01" value={moisture} onChange={(event) => setMoisture(event.target.value)} placeholder="0–100" disabled={busy}/><i>%</i></div></label><label className="profile-field"><span>Vendor / collection agency <small>Optional</small></span><input maxLength="190" value={vendorName} onChange={(event) => setVendorName(event.target.value)} disabled={busy}/></label><label className="profile-field profile-span"><span>Driver notes <small>Optional</small></span><textarea rows="2" maxLength="1000" value={notes} onChange={(event) => setNotes(event.target.value)} disabled={busy}/></label></div>
      <div className="driver-location-actions"><button type="button" className="button button-outline" onClick={captureLocation} disabled={busy || !consent}>{location ? 'Refresh one-time location' : 'Share current location'}</button><span>{location ? `Location captured · ±${Math.round(location.gpsAccuracyM)} m accuracy` : 'Location is required for submission'}</span></div>
      {error && <Flash flash={{ type: 'error', text: error }}/>}
      <div className="driver-photo-upload"><label className="profile-field"><span>Pickup photo <b>*</b><small>JPEG, PNG or WebP · up to 5 MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => setPhotoFile(event.target.files?.[0] || null)} disabled={busy || uploadingPhoto || photoUploaded}/></label>{photoUploaded ? <div className="driver-upload-status"><span>Private photo attached</span><a href={`/api/v1/pickup-evidence/${pickup.id}/photo`} target="_blank" rel="noreferrer">Open photo</a></div> : <button type="button" className="button button-outline" onClick={uploadPhoto} disabled={busy || uploadingPhoto || !photoFile}>{uploadingPhoto ? 'Uploading securely…' : 'Upload private photo'}</button>}</div>
      <div className="driver-evidence-notice">After review, the client confirms the collected weight or reports a discrepancy. The pickup stays open until confirmation.</div>
      <button className="button button-green" disabled={busy || !location || !photoUploaded || bagCodes.length !== Number(pickup.bagCount || 0)}>{busy ? 'Saving collection…' : 'Submit collection details'} <Icon name="check" size={14}/></button>
    </form>}
  </article>;
}

function DriverPickupsPage() {
  const [allPickups, setPickups] = useState([]);
  const [pickups, pickupFilter, filtered] = usePickupStatus(allPickups);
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
    {allPickups.length > 0 && pickupFilter}
    {loading ? <div className="waste-empty">Loading your assignments…</div> : pickups.length ? <div className="driver-pickup-list">{pickups.map((pickup) => <DriverPickupCard key={pickup.id + '-' + (pickup.revision || 0)} pickup={pickup} onSubmitted={async (message) => { setFlash({ type: 'success', text: message }); await load(); }}/>)}</div> : filtered ? <div className="waste-empty">No assignments match this status.</div> : <div className="waste-empty waste-empty-full"><b>No active assignments</b><span>New work will appear here after a pickup is assigned to your account.</span></div>}
  </section>;
}

function AdminPickupTrackingPage() {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastRefresh, setLastRefresh] = useState(null);
  async function load() {
    setError('');
    try {
      const response = await apiGet('/api/v1/admin/pickups/tracking');
      setSessions(response.data.sessions || []);
      setLastRefresh(new Date());
    } catch (caught) { setSessions([]); setError(caught.message || 'Pickup location data could not be loaded.'); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 15_000);
    const onVisibility = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  const activeCount = sessions.filter((item) => item.trackingStatus === 'active').length;
  const staleCount = sessions.filter((item) => item.trackingStatus === 'active' && (!item.capturedAt || Date.now() - new Date(item.capturedAt).getTime() > 60_000)).length;
  function formatTime(value) {
    if (!value) return 'No position received';
    const raw = typeof value === 'string' && /^\d{4}-\d\d-\d\d \d/.test(value) ? `${value.replace(' ', 'T')}Z` : value;
    const time = new Date(raw);
    return Number.isNaN(time.valueOf()) ? 'Time unavailable' : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(time);
  }
  return <section className="waste-page admin-tracking-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / COLLECTION OPERATIONS</div><h1>Live pickup tracking<span className="title-period">.</span></h1><p>Consent-based location updates for active collection assignments. Refreshes every 15 seconds while this page is visible.</p></div><button className="button button-outline" onClick={load} disabled={loading}>Refresh locations</button></div>
    {error && <Flash flash={{ type: 'error', text: error }}/>}
    <div className="tracking-summary"><article><span>ACTIVE SESSIONS</span><b>{loading && !lastRefresh ? '—' : activeCount}</b><small>Driver has started sharing for an assigned pickup</small></article><article><span>STALE UPDATES</span><b>{loading && !lastRefresh ? '—' : staleCount}</b><small>No location received in the last 60 seconds</small></article><article><span>VISIBLE RECORDS</span><b>{loading && !lastRefresh ? '—' : sessions.length}</b><small>Active and paused sessions · maximum 200</small></article></div>
    {sessions.length > 0 && <PickupMap sessions={sessions}/>}
    <section className="statutory-admin-section tracking-register"><div className="waste-toolbar"><div><span className="eyebrow">DRIVER LOCATION REGISTER</span><h2>Pickup sessions</h2><p>Coordinates are limited to authorized administrators and scoped supervisors. Opening a street map sends the selected coordinates to OpenStreetMap.</p></div><span className="record-label">{lastRefresh ? `UPDATED ${formatTime(lastRefresh)}` : 'AWAITING DATA'}</span></div>
      {loading && !lastRefresh ? <div className="waste-empty">Loading location sessions…</div> : sessions.length ? <div className="waste-table-wrap"><table className="client-table tracking-table"><thead><tr><th>PICKUP / CLIENT</th><th>DRIVER / VEHICLE</th><th>TRACKING</th><th>LAST POSITION · IST</th><th>GEOFENCE</th><th>MAP</th></tr></thead><tbody>{sessions.map((item) => {
        const timestamp = item.capturedAt ? new Date(typeof item.capturedAt === 'string' && /^\d{4}-\d\d-\d\d \d/.test(item.capturedAt) ? `${item.capturedAt.replace(' ', 'T')}Z` : item.capturedAt).getTime() : 0;
        const stale = item.trackingStatus === 'active' && (!timestamp || Date.now() - timestamp > 60_000);
        const hasPoint = item.latitude != null && item.longitude != null;
        const coordinates = hasPoint ? `${Number(item.latitude).toFixed(6)}, ${Number(item.longitude).toFixed(6)}` : '';
        const mapUrl = hasPoint ? `https://www.openstreetmap.org/?mlat=${encodeURIComponent(item.latitude)}&mlon=${encodeURIComponent(item.longitude)}#map=16/${encodeURIComponent(item.latitude)}/${encodeURIComponent(item.longitude)}` : null;
        return <tr key={item.sessionId}><td><b>Pickup #{item.pickupId}</b><small className="table-subline">{item.clientName}</small></td><td><b>{item.driverName}</b><small className="table-subline">{item.vehicleNumber || 'Vehicle not recorded'}</small></td><td><span className={`status-pill ${stale ? 'status-pending' : item.trackingStatus === 'active' ? 'status-active' : ''}`}><i/>{stale ? 'Stale location' : item.trackingStatus}</span><small className="table-subline">{item.pickupStatus?.replaceAll('_', ' ')}</small></td><td>{hasPoint ? <><b>{formatTime(item.capturedAt)}</b><small className="table-subline">{coordinates} · ±{Math.round(Number(item.accuracyM))} m</small></> : 'Waiting for first position'}</td><td><span className={`status-pill ${item.geofenceStatus === 'inside' ? 'status-active' : item.geofenceStatus === 'outside' ? 'status-pending' : ''}`}>{item.geofenceStatus || 'unknown'}</span><small className="table-subline">Start: {item.originGeofenceStatus || 'unknown'}</small></td><td>{mapUrl ? <a className="pickup-photo-link" href={mapUrl} target="_blank" rel="noreferrer">Street map ↗</a> : '—'}</td></tr>;
      })}</tbody></table></div> : <div className="waste-empty"><b>No pickup location sessions</b><span>When a driver consents and starts location sharing for an assigned pickup, the session appears here.</span></div>}
    </section>
    <p className="tracking-privacy-note">Location history is operationally sensitive. This web screen can display updates while the driver’s browser shares them; it does not itself provide guaranteed background tracking after a phone is locked or the browser is closed.</p>
  </section>;
}

const blankProfile = () => ({ companyName: '', address: '', geofence: { minLat: null, minLng: null, maxLat: null, maxLng: null }, contacts: Array.from({ length: 3 }, () => ({ name: '', designation: '', mobile: '', email: '' })), productsManufactured: '', productionCapacity: null, productionCapacityUnit: 'tonnes/year', cpcbPortalId: '', manpower: null, otherDetails: '', customFields: {}, reason: '', version: null });

function ClientProfilePage() {
  const [profile, setProfile] = useState(blankProfile);
  const [primary, setPrimary] = useState(null);
  const [pickupEmail, setPickupEmail] = useState(null);
  const [verificationQueued, setVerificationQueued] = useState(false);
  async function requestVerification() {
    if (!pickupEmail?.enabled || busy) return;
    setBusy(true); setFlash(null); setVerificationQueued(false);
    try {
      const result = await apiMutate('/api/v1/auth/contact-verification/request', 'POST', {});
      setVerificationQueued(true);
      setFlash({ type: 'success', text: result.message });
    } catch (err) {
      if (err.code === 'EMAIL_DELIVERY_DISABLED') setPickupEmail(current => ({ ...current, enabled:false }));
      else setFlash({ type: 'error', text: err.message });
    }
    finally { setBusy(false); }
  }
  const [form1Fields, setForm1Fields] = useState([]);
  const [profileStatus, setProfileStatus] = useState('not_started');
  const [reviewMessage, setReviewMessage] = useState('');
  const [pending, setPending] = useState(null);
  const [lastReview, setLastReview] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(null);
  async function load() {
    setLoaded(false);
    setError('');
    try {
      const response = await apiGet('/api/v1/clients/me/profile');
      setForm1Fields(response.data.fields || []);
      setPrimary(response.data.profile?.contacts?.[0] ?? null);
      setPickupEmail(response.data.pickupEmail ?? null);
      setVerificationQueued(false);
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
  if (error) return <section className="profile-page"><div className="page-title-row"><div><div className="eyebrow">CLIENT ONBOARDING / FORM 1</div><h1>Company profile<span className="title-period">.</span></h1><p>Your saved company information could not be loaded.</p></div></div><div className="overview-error" role="alert"><span>{error}</span><button className="button button-outline" onClick={load}>Retry</button></div></section>;
  const status = profileStatus;
  return <section className="profile-page">
    <div className="page-title-row"><div><div className="eyebrow">CLIENT ONBOARDING / FORM 1</div><h1>Company profile<span className="title-period">.</span></h1><p>Tell your organization’s reviewers about your facility and primary contacts.</p></div><span className={`status-pill status-${status === 'approved' ? 'active' : status === 'pending_review' ? 'pending' : 'disabled'}`}><i/>{status.replaceAll('_', ' ')}</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}{error && <Flash flash={{ type: 'error', text: error }}/>}
    {pending && <div className="profile-notice"><b>In review</b><span>Your {pending.request_type === 'initial' ? 'initial profile' : 'requested changes'} was sent for review on {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(pending.created_at))}. You can continue once a reviewer responds.</span></div>}
    {lastReview?.status === 'rejected' && !pending && <div className="profile-notice profile-returned"><b>Reviewer response</b><span>{lastReview.review_remarks || reviewMessage || 'Please review and resubmit your company details.'}</span></div>}
    {status === 'approved' && <div className="profile-notice">
      <b>Pickup confirmation email</b>
      {!primary?.email ? <span>Add an email for your primary contact and submit the change for review.</span> :
        <><span>{primary.email} · {primary.emailVerified ? 'Verified' : 'Unverified'}</span>
          {!pickupEmail?.enabled ? <span role="status">{pickupEmail?.codeRequired === false
            ? 'Pickup codes are off in this workspace. Email verification is unavailable until your administrator enables email.'
            : 'Your company profile is approved. Pickup confirmation needs email delivery. Ask your administrator to enable it.'}</span>
            : !primary.emailVerified && <>
              <span>{pickupEmail.testOnly ? 'Local inbox test only. This verifies your contact. Client email and pickup codes remain off.' :
                verificationQueued ? 'Check the primary contact inbox. Only the latest link works.' : 'Verify this address to receive pickup codes.'}</span>
              <button className="button button-outline" type="button" disabled={busy} onClick={requestVerification}>{verificationQueued ? 'Request another link' : pickupEmail.testOnly ? 'Send test link' : 'Send verification link'}</button>
            </>}</>}
    </div>}
    <form className="profile-form" onSubmit={(event) => { event.preventDefault(); save('submit'); }}>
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
      {form1Fields.length>0&&<section className="profile-section"><div className="profile-section-head"><span>04</span><div><h2>Additional organization fields</h2><p>Configured by your administrator for Form 1.</p></div></div><div className="profile-fields">{form1Fields.filter((field)=>field.field_type!=='file').map((field)=><label className="profile-field" key={field.field_key}><span>{field.label}{field.isRequired&&<b> *</b>}</span>{field.field_type==='textarea'?<textarea required={field.isRequired} maxLength="4000" value={profile.customFields[field.field_key]??''} onChange={(e)=>setField('customFields',{...profile.customFields,[field.field_key]:e.target.value})} disabled={Boolean(pending)}/>:field.field_type==='select'?<select required={field.isRequired} value={profile.customFields[field.field_key]??''} onChange={(e)=>setField('customFields',{...profile.customFields,[field.field_key]:e.target.value})} disabled={Boolean(pending)}><option value="">Choose an option</option>{field.options.map((option)=><option key={option} value={option}>{option}</option>)}</select>:<input required={field.isRequired} type={field.field_type==='number'?'number':field.field_type==='date'?'date':'text'} value={profile.customFields[field.field_key]??''} onChange={(e)=>setField('customFields',{...profile.customFields,[field.field_key]:e.target.value===''?'':field.field_type==='number'?Number(e.target.value):e.target.value})} disabled={Boolean(pending)}/>}</label>)}</div></section>}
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
  const [fieldForm, setFieldForm] = useState('form2');
  const [loading, setLoading] = useState(true);
  async function load(formKey = fieldForm) { setLoading(true); setError(''); try { const response = await apiGet(`/api/v1/admin/waste/settings?formKey=${formKey}`); setData(response.data); } catch (caught) { setError(caught.message); } finally { setLoading(false); } }
  useEffect(() => { load(fieldForm); }, [fieldForm]);
  async function mutate(path, method, body, message) { setBusy(true); setError(''); setFlash(null); try { const response = await apiMutate(path,method,body); setFlash({type:'success',text:response.message || message}); await load(); } catch (caught) { setError(caught.message); } finally { setBusy(false); } }
  const options = field.optionsText.split('\n').map((item) => item.trim()).filter(Boolean);
  return <section className="waste-page admin-waste-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / CONFIGURATION</div><h1>Waste setup<span className="title-period">.</span></h1><p>Maintain the waste taxonomy and organization-specific fields for Forms 1–5.</p></div></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>}
    {error && <div className="overview-error" role="alert"><span>{error}</span><button className="button button-outline" onClick={() => load()}>Retry</button></div>}
    {loading ? <div className="waste-empty" role="status">Loading waste setup…</div> : !error && <><section className="waste-settings-section"><div className="waste-toolbar"><div><span className="eyebrow">WASTE TAXONOMY</span><h2>Categories</h2><p>Existing disclosures retain their category history when a category is archived.</p></div></div>
      <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>CODE</th><th>CATEGORY</th><th>DESCRIPTION</th><th>STATUS</th><th></th></tr></thead><tbody>{data.categories.map((item)=><tr key={item.id}><td>{item.category_code}</td><td><b>{item.name}</b></td><td>{item.description || '—'}</td><td>{item.enabled ? 'Enabled' : 'Archived'}</td><td><button className="text-button" disabled={busy} onClick={()=>mutate(`/api/v1/admin/waste/categories/${item.id}`,'PATCH',{enabled:!item.enabled})}>{item.enabled?'Archive':'Enable'}</button></td></tr>)}</tbody></table></div>
      <form className="waste-settings-form" onSubmit={(event)=>{event.preventDefault(); mutate('/api/v1/admin/waste/categories','POST',category); setCategory({code:'',name:'',description:''});}}><h3>Add a category</h3><div className="waste-fields"><label className="profile-field"><span>Code</span><input required value={category.code} onChange={(e)=>setCategory({...category,code:e.target.value})} placeholder="e_waste"/></label><label className="profile-field"><span>Name</span><input required value={category.name} onChange={(e)=>setCategory({...category,name:e.target.value})}/></label><label className="profile-field waste-span"><span>Description</span><input value={category.description} onChange={(e)=>setCategory({...category,description:e.target.value})}/></label></div><button className="button button-green" disabled={busy}>Add category</button></form>
    </section>
    <section className="waste-settings-section"><div className="waste-toolbar"><div><span className="eyebrow">{fieldForm.toUpperCase()} / CUSTOM FIELDS</span><h2>Organization fields</h2><p>Field changes are versioned. Archived values remain on previously submitted records.</p></div><label className="statutory-filter"><span className="sr-only">Form to configure</span><select value={fieldForm} onChange={(e)=>setFieldForm(e.target.value)}>{['form1','form2','form3','form4','form5'].map((key)=><option key={key} value={key}>{key.toUpperCase()}</option>)}</select></label></div>
      <div className="waste-table-wrap"><table className="client-table"><thead><tr><th>FIELD</th><th>KEY / VERSION</th><th>TYPE</th><th>REQUIRED</th><th>STATUS</th><th></th></tr></thead><tbody>{data.fields.map((item)=><tr key={item.id}><td><b>{item.label}</b></td><td>{item.field_key} / v{item.schemaVersion}</td><td>{item.field_type}</td><td>{item.isRequired?'Yes':'No'}</td><td>{item.active?'Active':'Archived'}</td><td>{item.active&&<button className="text-button" disabled={busy} onClick={()=>mutate(`/api/v1/admin/waste/fields/${item.id}`,'PATCH',{active:false})}>Archive</button>}</td></tr>)}</tbody></table></div>
      <form className="waste-settings-form" onSubmit={(event)=>{event.preventDefault(); const body={formKey:fieldForm,fieldKey:field.fieldKey,label:field.label,fieldType:field.fieldType,required:field.required,options:field.fieldType==='select'?options:[]}; mutate('/api/v1/admin/waste/fields','POST',body); setField({fieldKey:'',label:'',fieldType:'text',required:false,optionsText:''});}}><h3>Add a {fieldForm.toUpperCase()} field</h3><div className="waste-fields"><label className="profile-field"><span>Key</span><input required value={field.fieldKey} onChange={(e)=>setField({...field,fieldKey:e.target.value})} placeholder="facility_reference"/></label><label className="profile-field"><span>Label</span><input required value={field.label} onChange={(e)=>setField({...field,label:e.target.value})}/></label><label className="profile-field"><span>Type</span><select value={field.fieldType} onChange={(e)=>setField({...field,fieldType:e.target.value})}>{['text','number','date','select','textarea',...(fieldForm==='form5'?['file']:[])].map((type)=><option key={type}>{type}</option>)}</select></label><label className="profile-field waste-checkbox"><span>Required</span><input type="checkbox" checked={field.required} onChange={(e)=>setField({...field,required:e.target.checked})}/></label>{field.fieldType==='select'&&<label className="profile-field waste-span"><span>Select options <small>One option per line; select fields need at least two.</small></span><textarea rows="3" value={field.optionsText} onChange={(e)=>setField({...field,optionsText:e.target.value})}/></label>}</div><button className="button button-green" disabled={busy}>Add custom field</button></form>
    </section></>}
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

const staffTabs = [
  ['client_records', 'Client records', ['supervisor', 'nagar_nigam']],
  ['mrf_operations', 'MRF operator · scoped transactions', ['supervisor']],
  ['mrf_operations', 'MRF stock · read only', ['nagar_nigam']],
  ['pickup_assignments', 'Collection assignment', ['supervisor']],
  ['pickup_review', 'Supervisor pickup review', ['supervisor']],
  ['municipal_reports', 'Municipal read-only reports', ['nagar_nigam']],
];

function AdminStaffAccessPage() {
  const [payload, setPayload] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [clientUserIds, setClientUserIds] = useState([]);
  const [facilityIds, setFacilityIds] = useState([]);
  const [tabKeys, setTabKeys] = useState([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('supervisor');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(null);
  const [error, setError] = useState('');

  async function load(preferredId = selectedId) {
    setError('');
    try {
      const response = await apiGet('/api/v1/admin/staff-access');
      setPayload(response.data);
      const found = response.data.staff.find((staff) => String(staff.id) === String(preferredId)) || response.data.staff[0];
      setSelectedId(found ? String(found.id) : '');
      setClientUserIds(found?.clientUserIds || []);
      setFacilityIds(found?.facilityIds || []);
      setTabKeys(found?.tabKeys || []);
    } catch (caught) { setError(caught.message || 'Staff access could not be loaded.'); }
  }
  useEffect(() => { load(''); }, []);

  function selectStaff(id) {
    setSelectedId(id);
    const staff = payload?.staff.find((item) => String(item.id) === id);
    setClientUserIds(staff?.clientUserIds || []);
    setFacilityIds(staff?.facilityIds || []);
    setTabKeys(staff?.tabKeys || []);
  }
  function toggle(list, setList, value) {
    setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  }
  async function create(event) {
    event.preventDefault(); setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate('/api/v1/admin/staff-access', 'POST', { name, email, password, role });
      setName(''); setEmail(''); setPassword('');
      setFlash({ type: 'success', text: response.message });
      await load(response.data.userId);
    } catch (caught) { setError(caught.message || 'Staff account could not be created.'); }
    finally { setBusy(false); }
  }
  async function save(event) {
    event.preventDefault(); if (!selectedId) return;
    setBusy(true); setError(''); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/admin/staff-access/${selectedId}`, 'PUT', { clientUserIds, facilityIds, tabKeys });
      setFlash({ type: 'success', text: response.message }); await load(selectedId);
    } catch (caught) { setError(caught.message || 'Staff scopes could not be saved.'); }
    finally { setBusy(false); }
  }

  const staff = payload?.staff || [];
  const selectedStaff = staff.find((item) => String(item.id) === selectedId);
  return <section className="drivers-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / STAFF ACCESS</div><h1>Scoped staff access<span className="title-period">.</span></h1><p>Create supervisor or municipal accounts and grant access only to selected clients, facilities and work sections.</p></div><span className="record-label">EXPLICIT ACCESS · DENY BY DEFAULT</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/ >}{error && <Flash flash={{ type: 'error', text: error }}/>}
    <section className="driver-account-panel"><div className="waste-toolbar"><div><span className="eyebrow">PROVISION ORGANIZATION STAFF</span><h2>Create a staff account</h2><p>These roles cannot be created through public sign-up. Each new account starts without client, facility or section access.</p></div></div>
      <form className="driver-account-form" onSubmit={create}>
        <label className="profile-field"><span>Staff name <b>*</b></span><input required maxLength={120} value={name} onChange={(event)=>setName(event.target.value)} autoComplete="name"/></label>
        <label className="profile-field"><span>Work email <b>*</b></span><input required type="email" maxLength={190} value={email} onChange={(event)=>setEmail(event.target.value)} autoComplete="email"/></label>
        <label className="profile-field"><span>Initial password <b>*</b></span><input required type="password" minLength={12} maxLength={128} value={password} onChange={(event)=>setPassword(event.target.value)} autoComplete="new-password"/><small>At least 12 characters. The portal stores only a one-way hash.</small></label>
        <label className="profile-field"><span>Staff role <b>*</b></span><select value={role} onChange={(event)=>setRole(event.target.value)}><option value="supervisor">Supervisor</option><option value="nagar_nigam">Municipal staff</option></select></label>
        <button className="button button-green" disabled={busy}>{busy ? 'Creating account…' : 'Create staff account'} <Icon name="arrow" size={15}/></button>
      </form>
    </section>
    <section className="driver-directory-panel"><div className="directory-toolbar"><div><h2>Access assignment</h2><span>{staff.length} scoped staff account{staff.length === 1 ? '' : 's'}</span></div><button className="text-button" onClick={()=>load()}>Refresh list</button></div>
      {!payload ? <div className="table-state">Loading staff access…</div> : !staff.length ? <div className="table-state empty-table"><h3>No staff accounts yet</h3><p>Create a supervisor or municipal account above, then select its allowed clients, facilities and sections.</p></div> : <form className="waste-settings-form" onSubmit={save}>
        <label className="profile-field"><span>Staff account</span><select value={selectedId} onChange={(event)=>selectStaff(event.target.value)}>{staff.map((item)=><option key={item.id} value={item.id}>{item.name} · {item.role.replaceAll('_',' ')} · {item.email}</option>)}</select></label>
        <div className="staff-scope-grid">
          <fieldset className="profile-field"><legend>Allowed clients</legend>{payload.clients.map((client)=><label className="scope-option" key={client.id}><input type="checkbox" checked={clientUserIds.includes(Number(client.id))} onChange={()=>toggle(clientUserIds,setClientUserIds,Number(client.id))}/><span>{client.name}<small>{client.email}</small></span></label>)}</fieldset>
          <fieldset className="profile-field"><legend>Allowed facilities</legend>{payload.facilities.map((facility)=><label className="scope-option" key={facility.id}><input type="checkbox" disabled={facility.status !== 'active'} checked={facilityIds.includes(Number(facility.id))} onChange={()=>toggle(facilityIds,setFacilityIds,Number(facility.id))}/><span>{facility.facilityName}<small>{facility.status}</small></span></label>)}</fieldset>
          <fieldset className="profile-field"><legend>Allowed sections</legend>{staffTabs.filter(([, , roles])=>roles.includes(selectedStaff?.role)).map(([key,label])=><label className="scope-option" key={key}><input type="checkbox" checked={tabKeys.includes(key)} onChange={()=>toggle(tabKeys,setTabKeys,key)}/><span>{label}</span></label>)}</fieldset>
        </div>
        <button className="button button-green" disabled={busy}>{busy ? 'Saving access…' : 'Save staff access'}</button>
      </form>}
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
        {Object.entries(proposed?.customFields || p.customFields || {}).length>0&&<div className="review-profile-grid">{Object.entries(proposed?.customFields || p.customFields || {}).map(([key,value])=><div key={key}><small>{key.replaceAll('_',' ').toUpperCase()}</small><b>{String(value)}</b></div>)}</div>}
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
  const [form4Fields, setForm4Fields] = useState([]); const [customFields, setCustomFields] = useState({});
  const [name, setName] = useState(''); const [validFrom, setValidFrom] = useState(''); const [validUntil, setValidUntil] = useState('');
  const [renewalApplied, setRenewalApplied] = useState(false); const [file, setFile] = useState(null);
  const fileInput = useRef(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [flash, setFlash] = useState(null);
  async function load() { setLoading(true); setError(''); try { const result=(await apiGet('/api/v1/clients/me/statutory-documents')).data; setDocuments(result.documents || []); setForm4Fields(result.fields || []); } catch (caught) { setError(caught.message); } finally { setLoading(false); } }
  useEffect(() => { load(); }, []);
  async function submit(event) {
    event.preventDefault(); setError(''); setFlash(null); if (!file) { setError('Choose the document file to upload.'); return; }
    setBusy(true);
    try {
      const metadata = { documentType: type, documentName: name.trim(), validFrom: validFrom || null, validUntil: validUntil || null, renewalApplied, customFields };
      const result = await apiUpload('/api/v1/clients/me/statutory-documents', file, metadata);
      setFlash({ type: 'success', text: result.message }); setName(''); setValidFrom(''); setValidUntil(''); setRenewalApplied(false); setCustomFields({}); setFile(null); if (fileInput.current) fileInput.current.value = ''; await load();
    } catch (caught) { setError(caught.message); } finally { setBusy(false); }
  }
  return <section className="waste-page statutory-page">
    <div className="page-title-row"><div><div className="eyebrow">CLIENT OPERATIONS / FORM 4</div><h1>Statutory documents<span className="title-period">.</span></h1><p>Keep approvals and renewal evidence together. Each upload is retained as a separate version for administrator review.</p></div><span className="record-label">PRIVATE RECORDS · INDIA / IST</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{ type: 'error', text: error }} onDismiss={() => setError('')}/>}
    <DocumentCalendar revision={documents.map(d=>d.id+'-'+d.status).join(',')}/>
    <section className="waste-editor statutory-editor"><div className="waste-editor-head"><div><span className="eyebrow">NEW DOCUMENT VERSION</span><h2>Submit an approval record</h2><p>Upload a PDF or image. Validity dates are recorded as supplied and checked by an authorized reviewer.</p></div></div>
      <form className="statutory-form" onSubmit={submit}>
        <label className="profile-field"><span>Document type <b>*</b></span><select value={type} onChange={(event)=>setType(event.target.value)} disabled={busy}><option>Consent to Operate (CTO)</option><option>Ground Water NOC (CGWA)</option><option>PCB authorization</option><option>Other statutory approval</option></select></label>
        <label className="profile-field"><span>Document title <b>*</b></span><input required minLength="2" maxLength="180" value={name} onChange={(event)=>setName(event.target.value)} placeholder="Approval or certificate title" disabled={busy}/></label>
        <label className="profile-field"><span>Valid from</span><input type="date" value={validFrom} onChange={(event)=>setValidFrom(event.target.value)} disabled={busy}/></label>
        <label className="profile-field"><span>Valid until</span><input type="date" value={validUntil} min={validFrom || undefined} onChange={(event)=>setValidUntil(event.target.value)} disabled={busy}/></label>
        <label className="profile-field statutory-file-field"><span>Evidence file <b>*</b></span><input ref={fileInput} required type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event)=>setFile(event.target.files?.[0] || null)} disabled={busy}/><small>PDF, JPEG, PNG or WebP · maximum 10 MB · private access</small></label>
        <label className="statutory-renewal"><input type="checkbox" checked={renewalApplied} onChange={(event)=>setRenewalApplied(event.target.checked)} disabled={busy}/><span>Renewal has been applied for</span></label>
        {form4Fields.filter((field)=>field.field_type!=='file').map((field)=><label className="profile-field" key={field.field_key}><span>{field.label}{field.isRequired&&<> <b>*</b></>}</span>{field.field_type==='textarea'?<textarea required={field.isRequired} maxLength="4000" value={customFields[field.field_key]??''} onChange={(e)=>setCustomFields((current)=>({...current,[field.field_key]:e.target.value}))} disabled={busy}/>:field.field_type==='select'?<select required={field.isRequired} value={customFields[field.field_key]??''} onChange={(e)=>setCustomFields((current)=>({...current,[field.field_key]:e.target.value}))} disabled={busy}><option value="">Choose</option>{field.options.map((option)=><option key={option} value={option}>{option}</option>)}</select>:<input required={field.isRequired} type={field.field_type==='number'?'number':field.field_type==='date'?'date':'text'} value={customFields[field.field_key]??''} onChange={(e)=>setCustomFields((current)=>({...current,[field.field_key]:e.target.value===''?'':field.field_type==='number'?Number(e.target.value):e.target.value}))} disabled={busy}/>}</label>)}
        <div className="waste-form-actions"><span>Submitted records cannot be edited in place. Upload a new version for renewal or correction.</span><button className="button button-green" disabled={busy}>{busy ? 'Uploading document…' : 'Submit for review'} <Icon name="arrow" size={15}/></button></div>
      </form>
    </section>
    <section className="statutory-history"><div className="waste-toolbar"><div><span className="eyebrow">DOCUMENT REGISTER</span><h2>Approval history</h2><p>All submitted versions for your organization.</p></div><span className="status-pill status-active">{documents.length} {documents.length === 1 ? 'record' : 'records'}</span></div>
      {loading ? <div className="waste-empty">Loading statutory documents…</div> : documents.length ? <div className="statutory-list">{documents.map((doc)=><article className="statutory-card" key={doc.id}><div className="statutory-card-main"><div><span className="eyebrow">{doc.document_type} · VERSION {doc.version}</span><h3>{doc.document_name}</h3><p>Valid {doc.valid_from ? `from ${DocumentDate({value:doc.valid_from})}` : 'from date not recorded'} · {DocumentDate({value:doc.valid_until})}</p>{Object.entries(doc.customFields||{}).map(([key,value])=><small className="table-subline" key={key}>{key.replaceAll('_',' ')}: {String(value)}</small>)}{doc.renewalApplied && <small className="statutory-renewal-note">Renewal applied for</small>}{doc.review_remarks && <p className="statutory-review-note">Reviewer: {doc.review_remarks}</p>}</div><span className={`status-pill statutory-status status-${doc.status === 'approved' ? 'active' : doc.status === 'changes_requested' ? 'disabled' : 'pending'}`}>{doc.status.replaceAll('_',' ')}</span></div><div className="statutory-source-tools"><DocumentPreview doc={doc}/><a className="button button-outline statutory-download" href={`/api/v1/document-files/${doc.id}`}>Download evidence <Icon name="arrow" size={14}/></a></div></article>)}</div> : <div className="waste-empty waste-empty-full"><b>No statutory documents submitted</b><span>Upload an approval above to start your organization’s Form 4 record.</span></div>}
    </section>
  </section>;
}

function DocumentAiAdvice({ analysis }) {
  if (!analysis) return null;
  if (analysis.status !== 'completed' || !analysis.result) return <aside className="document-ai-advice document-ai-failed"><b>AI analysis unavailable</b><span>The last attempt did not complete. The document remains in its human review queue.</span></aside>;
  const result = analysis.result;
  const typeText = { matches: 'Likely matches declared type', mismatch: 'Possible type mismatch', unclear: 'Type could not be confirmed' }[result.documentTypeAssessment];
  return <section className="document-ai-advice" aria-label="AI document analysis advisory">
    <div className="document-ai-heading"><div><span className="eyebrow">AI ADVISORY · HUMAN DECISION REQUIRED</span><h4>Document reading notes</h4></div><small>{analysis.model}</small></div>
    <p>{result.summary}</p><p className="document-ai-type"><b>Document type:</b> {typeText}</p>
    {result.extractedFields.length > 0 && <div className="document-ai-fields"><b>Extracted details</b>{result.extractedFields.map((field,index)=><div key={`${field.label}-${index}`}><span>{field.label} <small>{field.confidence} confidence</small></span><strong>{field.value || 'Not identified'}</strong>{field.evidence && <small>Evidence: {field.evidence}</small>}</div>)}</div>}
    {result.potentialIssues.length > 0 && <div className="document-ai-issues"><b>Points to verify</b>{result.potentialIssues.map((item,index)=><div key={`${item.title}-${index}`}><span className={`document-ai-severity severity-${item.severity}`}>{item.severity}</span><strong>{item.title}</strong><p>{item.details}</p>{item.evidence && <small>Evidence: {item.evidence}</small>}</div>)}</div>}
    {result.unreadableSections.length > 0 && <p><b>Unreadable sections:</b> {result.unreadableSections.join('; ')}</p>}
    <p className="document-ai-disclaimer">Check each note against the original file. This analysis does not interpret the law or change the approval status.</p>
  </section>;
}

function AdminStatutoryDocumentsPage() {
  const [documents, setDocuments] = useState([]); const [filter, setFilter] = useState('pending'); const [remarks, setRemarks] = useState({});
  const [aiEnabled, setAiEnabled] = useState(false); const [aiConsent, setAiConsent] = useState({}); const [aiBusyId, setAiBusyId] = useState(null);
  const [busyId, setBusyId] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [flash, setFlash] = useState(null);
  async function load(nextFilter = filter) {
    setLoading(true); setError('');
    try {
      const suffix = nextFilter === 'all' ? '' : `?status=${encodeURIComponent(nextFilter)}`;
      const payload = (await apiGet(`/api/v1/admin/documents${suffix}`)).data;
      setDocuments(payload.documents || []); setAiEnabled(Boolean(payload.aiAnalysis?.enabled));
    } catch (caught) { setError(caught.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(filter); }, [filter]);
  async function review(event, doc, decision) {
    event.preventDefault(); setBusyId(doc.id); setError(''); setFlash(null);
    try { const result = await apiMutate(`/api/v1/admin/documents/${doc.id}/review`, 'PATCH', { decision, datesChecked: decision==='approved' && event.currentTarget.elements.datesChecked.checked, remarks: remarks[doc.id] || '' }); setFlash({ type: 'success', text: result.message }); await load(); }
    catch (caught) { setError(caught.message); }
    finally { setBusyId(null); }
  }
  async function analyze(doc) {
    if (!aiConsent[doc.id]) { setError('Confirm the external processing notice before requesting AI analysis.'); return; }
    setAiBusyId(doc.id); setError(''); setFlash(null);
    try {
      const response = await apiMutate(`/api/v1/admin/documents/${doc.id}/ai-analysis`, 'POST', { confirmExternalProcessing: true });
      const latestAiAnalysis = { ...response.data, status: 'completed', result: response.data.result };
      setDocuments((current) => current.map((item) => item.id === doc.id ? { ...item, latestAiAnalysis } : item));
      setAiConsent((current) => ({ ...current, [doc.id]: false }));
      setFlash({ type: 'success', text: response.message });
    } catch (caught) { setError(caught.message); }
    finally { setAiBusyId(null); }
  }
  return <section className="waste-page statutory-page admin-statutory-page">
    <div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / FORM 4</div><h1>Statutory documents<span className="title-period">.</span></h1><p>Review client approvals, validity dates and renewal submissions.</p></div><span className="record-label">PRIVATE EVIDENCE · AUTHORIZED ACCESS</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{ type: 'error', text: error }} onDismiss={() => setError('')}/>}
    <DocumentCalendar admin revision={documents.map(d=>d.id+'-'+d.status).join(',')}/>
    <section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">DOCUMENT QUEUE</span><h2>Client submissions</h2><p>Documents remain versioned; review decisions are recorded with reviewer and timestamp.</p></div><label className="statutory-filter"><span className="sr-only">Filter documents</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="pending">Awaiting review</option><option value="expiring">Expires within 90 days</option><option value="expired">Expired</option><option value="approved">Approved</option><option value="changes_requested">Changes requested</option><option value="all">All records</option></select></label></div>
      {aiEnabled && <aside className="document-ai-notice"><b>Optional AI document analysis</b><span>It sends a pending file to OpenAI and may incur provider charges. Results are advisory; only an administrator can approve or return a document.</span></aside>}
      {!aiEnabled && <aside className="document-ai-notice document-ai-notice-muted"><b>AI analysis is off</b><span>To enable it, configure AI_PROVIDER, AI_API_KEY and AI_MODEL on the server, then set ENABLE_AI=true.</span></aside>}
      {loading ? <div className="waste-empty">Loading document register…</div> : documents.length ? <div className="statutory-list">{documents.map((doc) => <article className="statutory-card admin-statutory-card" key={doc.id}>
        <div className="statutory-card-main"><div><span className="eyebrow">{doc.document_type} · VERSION {doc.version}</span><h3>{doc.document_name}</h3><p><b>{doc.client_name}</b> · {doc.email}</p><p>Validity: {doc.valid_from ? DocumentDate({ value: doc.valid_from }) : 'Not recorded'} to {DocumentDate({ value: doc.valid_until })}</p>{Object.entries(doc.customFields || {}).length > 0 && <div className="form5-file-list">{Object.entries(doc.customFields).map(([key, value]) => <span key={key}><b>{key.replaceAll('_', ' ')}:</b> {String(value)}</span>)}</div>}{doc.renewalApplied && <small className="statutory-renewal-note">Renewal applied for</small>}{doc.review_remarks && <p className="statutory-review-note">Previous review by {doc.reviewer_name || 'administrator'}{doc.reviewed_at ? ` on ${new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(doc.reviewed_at))}` : ''}: {doc.review_remarks}</p>}</div><span className={`status-pill statutory-status status-${doc.status === 'approved' ? 'active' : doc.status === 'changes_requested' ? 'disabled' : 'pending'}`}>{doc.status.replaceAll('_', ' ')}</span></div>
        <DocumentAiAdvice analysis={doc.latestAiAnalysis}/>
        <div className="statutory-admin-actions"><DocumentPreview doc={doc} admin/><a className="button button-outline" href={`/api/v1/document-files/${doc.id}`}>Download private file <Icon name="arrow" size={14}/></a>
          {doc.status === 'pending_review' && aiEnabled && <div className="document-ai-control"><label><input type="checkbox" checked={Boolean(aiConsent[doc.id])} onChange={(event) => setAiConsent((current) => ({ ...current, [doc.id]: event.target.checked }))} disabled={Boolean(aiBusyId)}/><span>I authorize sending this private file to OpenAI for advisory analysis.</span></label><button type="button" className="button button-outline" onClick={() => analyze(doc)} disabled={aiBusyId === doc.id || Boolean(aiBusyId) || !aiConsent[doc.id]}>{aiBusyId === doc.id ? 'Analyzing…' : doc.latestAiAnalysis ? 'Run analysis again' : 'Analyze document'}</button></div>}
          {doc.status === 'pending_review' && <form className="statutory-review-form" onSubmit={(event) => review(event, doc, 'approved')}><label className="reader-check"><input type="checkbox" name="datesChecked" required/>I checked the validity dates against the original, including any missing dates.</label><label className="profile-field"><span>Review note <small>Required when requesting changes</small></span><textarea rows="2" maxLength="1000" value={remarks[doc.id] || ''} onChange={(event) => setRemarks((current) => ({ ...current, [doc.id]: event.target.value }))}/></label><div><button type="button" className="button button-outline" disabled={busyId === doc.id || !remarks[doc.id]?.trim()} onClick={(event) => review(event, doc, 'changes_requested')}>Request changes</button><button className="button button-green" disabled={busyId === doc.id}>{busyId === doc.id ? 'Saving…' : 'Approve document'} <Icon name="check" size={14}/></button></div></form>}
        </div>
      </article>)}</div> : <div className="waste-empty waste-empty-full"><b>No documents match this filter</b><span>Choose another queue to review statutory records.</span></div>}
    </section>
  </section>;
}

const todayDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const emptyEvidenceForm = () => ({ evidenceDate: todayDate(), categoryId: '', quantityKg: '', dailyWasteLogId: '', pickupId: '', mrfMovementId: '', weighbridgeSlipNumber: '', recyclerName: '', pcbRegistration: '', gstInvoiceNumber: '', ewayBillNumber: '', customFields: {} });
const evidenceStatusClass = (status) => status === 'approved' ? 'active' : status === 'changes_requested' ? 'disabled' : status === 'pending_review' ? 'pending' : 'neutral';

function ClientDocumentaryEvidencePage() {
  const [payload, setPayload] = useState({ evidence: [], categories: [], dailyLogs: [], pickups: [], mrfReceipts: [], fields: [] });
  const [form, setForm] = useState(emptyEvidenceForm); const [draftId, setDraftId] = useState(null); const [slipFile, setSlipFile] = useState(null); const [supportFiles, setSupportFiles] = useState({});
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [flash, setFlash] = useState(null);
  async function load() { setLoading(true); setError(''); try { setPayload((await apiGet('/api/v1/clients/me/documentary-evidence')).data); } catch (caught) { setError(caught.message); } finally { setLoading(false); } }
  useEffect(() => { load(); }, []);
  const matchingLogs = payload.dailyLogs.filter((item) => !form.categoryId || Number(item.categoryId) === Number(form.categoryId));
  const matchingReceipts = payload.mrfReceipts.filter((item) => (!form.categoryId || Number(item.categoryId) === Number(form.categoryId)) && (!form.pickupId || Number(item.pickupId) === Number(form.pickupId)));
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  function editEvidence(item) {
    setDraftId(item.id); setForm({ evidenceDate: String(item.evidenceDate).slice(0, 10), categoryId: String(item.categoryId), quantityKg: String(item.quantityKg), dailyWasteLogId: item.dailyWasteLogId ? String(item.dailyWasteLogId) : '', pickupId: item.pickupId ? String(item.pickupId) : '', mrfMovementId: item.mrfMovementId ? String(item.mrfMovementId) : '', weighbridgeSlipNumber: item.weighbridgeSlipNumber || '', recyclerName: item.recyclerName || '', pcbRegistration: item.pcbRegistration || '', gstInvoiceNumber: item.gstInvoiceNumber || '', ewayBillNumber: item.ewayBillNumber || '', customFields: item.customFields || {} });
    setSlipFile(null); setSupportFiles({}); window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  async function submit(event) {
    event.preventDefault(); setError(''); setFlash(null);
    const requiredFileFields = payload.fields.filter((field) => field.field_type === 'file' && field.isRequired);
    if (!slipFile && !draftId) { setError('Attach the required weighbridge slip before submitting.'); return; }
    for (const field of requiredFileFields) if (!supportFiles[field.field_key] && !draftId) { setError(`Attach the required file: ${field.label}.`); return; }
    setBusy(true);
    try {
      const body = { ...form, categoryId: Number(form.categoryId), dailyWasteLogId: form.dailyWasteLogId ? Number(form.dailyWasteLogId) : null, pickupId: form.pickupId ? Number(form.pickupId) : null, mrfMovementId: form.mrfMovementId ? Number(form.mrfMovementId) : null };
      const result = draftId
        ? await apiMutate(`/api/v1/clients/me/documentary-evidence/${draftId}`, 'PUT', body)
        : await apiMutate('/api/v1/clients/me/documentary-evidence', 'POST', body);
      const id = draftId || result.data.id;
      setDraftId(id);
      const files = [...(slipFile ? [{ file: slipFile, type: 'weighbridge_slip' }] : []), ...Object.entries(supportFiles).filter(([, file]) => file).map(([type, file]) => ({ file, type }))];
      for (const item of files) await apiUpload(`/api/v1/clients/me/documentary-evidence/${id}/attachments`, item.file, { documentType: item.type, originalName: item.file.name });
      const submitted = await apiMutate(`/api/v1/clients/me/documentary-evidence/${id}/submit`, 'POST', {});
      setFlash({ type: 'success', text: submitted.message }); setForm(emptyEvidenceForm()); setDraftId(null); setSlipFile(null); setSupportFiles({}); await load();
    } catch (caught) { setError(caught.message); }
    finally { setBusy(false); }
  }
  return <section className="waste-page statutory-page form5-page">
    <div className="page-title-row"><div><div className="eyebrow">CLIENT OPERATIONS / FORM 5</div><h1>Documentary evidence<span className="title-period">.</span></h1><p>Record material transfers to authorized recyclers and retain the supporting chain of custody.</p></div><span className="record-label">PRIVATE EVIDENCE · INDIA / IST</span></div>
    {flash && <Flash flash={flash} onDismiss={() => setFlash(null)}/>} {error && <Flash flash={{ type: 'error', text: error }} onDismiss={() => setError('')}/>}
    <section className="waste-editor statutory-editor"><div className="waste-editor-head"><div><span className="eyebrow">{draftId ? `DRAFT #${draftId}` : 'NEW FORM 5 RECORD'}</span><h2>{draftId ? 'Update and resubmit evidence' : 'Record a material transfer'}</h2><p>Link the evidence to a measured log, collection or MRF receipt where applicable. The weighbridge slip is required.</p></div>{draftId && <button type="button" className="button button-outline" onClick={() => { setDraftId(null); setForm(emptyEvidenceForm()); setSlipFile(null); setSupportFiles({}); }}>Start new record</button>}</div>
      <form className="form5-form" onSubmit={submit}>
        <label className="profile-field"><span>Evidence date <b>*</b></span><input required type="date" max={todayDate()} value={form.evidenceDate} onChange={(e)=>update('evidenceDate',e.target.value)} disabled={busy}/></label>
        <label className="profile-field"><span>Waste stream <b>*</b></span><select required value={form.categoryId} onChange={(e)=>setForm((current)=>({...current,categoryId:e.target.value,dailyWasteLogId:'',mrfMovementId:''}))} disabled={busy}><option value="">Choose a stream</option>{payload.categories.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="profile-field"><span>Transferred quantity (kg) <b>*</b></span><input required inputMode="decimal" pattern="(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?" value={form.quantityKg} onChange={(e)=>update('quantityKg',e.target.value)} placeholder="0.000" disabled={busy}/></label>
        <label className="profile-field"><span>Recycler / receiving facility <b>*</b></span><input required minLength="2" maxLength="190" value={form.recyclerName} onChange={(e)=>update('recyclerName',e.target.value)} placeholder="Registered receiving facility" disabled={busy}/></label>
        <label className="profile-field"><span>Measured daily log</span><select value={form.dailyWasteLogId} onChange={(e)=>update('dailyWasteLogId',e.target.value)} disabled={busy}><option value="">No linked daily log</option>{matchingLogs.map((item)=><option key={item.id} value={item.id}>#{item.id} · {item.measuredOn} · {item.measuredWeightKg} kg</option>)}</select></label>
        <label className="profile-field"><span>Completed collection</span><select value={form.pickupId} onChange={(e)=>setForm((current)=>({...current,pickupId:e.target.value,mrfMovementId:''}))} disabled={busy}><option value="">No linked pickup</option>{payload.pickups.map((item)=><option key={item.id} value={item.id}>Pickup #{item.id} · {item.status}</option>)}</select></label>
        <label className="profile-field"><span>MRF receipt</span><select value={form.mrfMovementId} onChange={(e)=>update('mrfMovementId',e.target.value)} disabled={busy}><option value="">No linked MRF receipt</option>{matchingReceipts.map((item)=><option key={item.id} value={item.id}>Receipt #{item.id} · {item.quantityKg} kg</option>)}</select></label>
        <label className="profile-field"><span>Weighbridge slip number</span><input maxLength="120" value={form.weighbridgeSlipNumber} onChange={(e)=>update('weighbridgeSlipNumber',e.target.value)} disabled={busy}/></label>
        <label className="profile-field"><span>PCB authorization / registration</span><input maxLength="190" value={form.pcbRegistration} onChange={(e)=>update('pcbRegistration',e.target.value)} disabled={busy}/></label>
        <label className="profile-field"><span>GST invoice number</span><input maxLength="120" value={form.gstInvoiceNumber} onChange={(e)=>update('gstInvoiceNumber',e.target.value)} disabled={busy}/></label>
        <label className="profile-field"><span>E-way bill number</span><input maxLength="120" value={form.ewayBillNumber} onChange={(e)=>update('ewayBillNumber',e.target.value)} disabled={busy}/></label>
        {payload.fields.filter((field)=>field.field_type!=='file').map((field)=><label className="profile-field" key={field.field_key}><span>{field.label}{field.isRequired&&<> <b>*</b></>}</span>{field.field_type==='textarea'?<textarea required={field.isRequired} maxLength="4000" value={form.customFields[field.field_key]||''} onChange={(e)=>update('customFields',{...form.customFields,[field.field_key]:e.target.value})} disabled={busy}/>:field.field_type==='select'?<select required={field.isRequired} value={form.customFields[field.field_key]||''} onChange={(e)=>update('customFields',{...form.customFields,[field.field_key]:e.target.value})} disabled={busy}><option value="">Choose</option>{(field.options||[]).map((option)=><option key={option} value={option}>{option}</option>)}</select>:<input required={field.isRequired} type={field.field_type==='number'?'number':field.field_type==='date'?'date':'text'} maxLength={field.field_type==='text'?500:undefined} value={form.customFields[field.field_key]??''} onChange={(e)=>update('customFields',{...form.customFields,[field.field_key]:field.field_type==='number'&&e.target.value?Number(e.target.value):e.target.value})} disabled={busy}/>}</label>)}
        <label className="profile-field form5-upload"><span>Weighbridge slip <b>*</b></span><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e)=>setSlipFile(e.target.files?.[0]||null)} disabled={busy}/><small>PDF, JPEG, PNG or WebP · maximum 10 MB{draftId?' · attach a replacement if needed':''}</small></label>
        {payload.fields.filter((field)=>field.field_type==='file').map((field)=><label className="profile-field form5-upload" key={field.field_key}><span>{field.label}{field.isRequired&&<> <b>*</b></>}</span><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e)=>setSupportFiles((current)=>({...current,[field.field_key]:e.target.files?.[0]||null}))} disabled={busy}/><small>Private attachment · maximum 10 MB</small></label>)}
        <div className="waste-form-actions form5-actions"><span>Submitting sends this version to an administrator. Returned records can be edited and resubmitted.</span><button className="button button-green" disabled={busy || loading || !payload.categories.length}>{busy?'Saving and submitting…':draftId?'Update and resubmit':'Submit Form 5'} <Icon name="arrow" size={15}/></button></div>
      </form>
    </section>
    <section className="statutory-history"><div className="waste-toolbar"><div><span className="eyebrow">FORM 5 REGISTER</span><h2>Transfer evidence</h2><p>Private supporting files are available only to your organization and authorized administrators.</p></div><span className="status-pill status-active">{payload.evidence.length} records</span></div>
      {loading?<div className="waste-empty">Loading documentary evidence…</div>:payload.evidence.length?<div className="statutory-list">{payload.evidence.map((item)=><article className="statutory-card" key={item.id}><div className="statutory-card-main"><div><span className="eyebrow">FORM 5 · VERSION {item.version} · {item.evidenceDate}</span><h3>{item.recyclerName}</h3><p>{item.categoryName} · {kg(item.quantityKg)} · {item.fileCount} private file(s)</p>{item.reviewRemarks&&<p className="statutory-review-note">Administrator: {item.reviewRemarks}</p>}</div><span className={`status-pill statutory-status status-${evidenceStatusClass(item.status)}`}>{item.status.replaceAll('_',' ')}</span></div><div className="form5-file-list">{item.files.map((file)=><a key={file.id} className="text-link" href={file.url}>Download {file.documentType.replaceAll('_',' ')} · {file.originalName} ↗</a>)}</div>{['draft','changes_requested'].includes(item.status)&&<button className="button button-outline" onClick={()=>editEvidence(item)}>Edit and resubmit</button>}</article>)}</div>:<div className="waste-empty waste-empty-full"><b>No Form 5 evidence submitted</b><span>Complete the transfer form above to start the documentary record.</span></div>}
    </section>
  </section>;
}

function AdminDocumentaryEvidencePage() {
  const [records, setRecords] = useState([]); const [filter, setFilter] = useState({ status: 'pending_review', q: '' });
  const [loading, setLoading] = useState(true); const [busyId, setBusyId] = useState(null); const [remarks, setRemarks] = useState({}); const [error, setError] = useState(''); const [flash, setFlash] = useState(null);
  async function load(next = filter) { setLoading(true); setError(''); try { const query = new URLSearchParams(Object.entries(next).filter(([,value])=>value)); setRecords((await apiGet(`/api/v1/admin/documentary-evidence?${query}`)).data.records || []); } catch (caught) { setError(caught.message); } finally { setLoading(false); } }
  useEffect(()=>{load(filter);},[filter.status]);
  async function review(record, decision) { setBusyId(record.id); setError(''); setFlash(null); try { const result=await apiMutate(`/api/v1/admin/documentary-evidence/${record.id}/review`,'PATCH',{decision,remarks:remarks[record.id]||''}); setFlash({type:'success',text:result.message}); await load(); } catch(caught){setError(caught.message)} finally{setBusyId(null)} }
  async function exportCsv() { try { const token=await getCsrfToken(); const response=await fetch('/api/v1/admin/documentary-evidence/export.csv',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':token},body:JSON.stringify(filter)}); if(!response.ok){const body=await response.json();throw new Error(body.error?.message||'CSV export failed.')} const url=URL.createObjectURL(await response.blob());const link=document.createElement('a');link.href=url;link.download='form5-evidence.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000); } catch(caught){setError(caught.message)} }
  return <section className="insight-page form5-page"><div className="page-title-row"><div><div className="eyebrow">ADMINISTRATION / FORM 5</div><h1>Documentary evidence<span className="title-period">.</span></h1><p>Review client transfer records and their supporting private files.</p></div><button className="button button-green" onClick={exportCsv}>Download CSV</button></div>
    {flash&&<Flash flash={flash} onDismiss={()=>setFlash(null)}/>} {error&&<Flash flash={{type:'error',text:error}} onDismiss={()=>setError('')}/>}
    <section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">FORM 5 REVIEW QUEUE</span><h2>Client submissions</h2><p>Approve complete evidence or return it with a clear reason.</p></div><span className="status-pill status-active">{records.length} shown</span></div>
      <form className="form5-admin-filters" onSubmit={(e)=>{e.preventDefault();load(filter)}}><label className="profile-field"><span>Status</span><select value={filter.status} onChange={(e)=>setFilter((current)=>({...current,status:e.target.value}))}><option value="pending_review">Awaiting review</option><option value="changes_requested">Changes requested</option><option value="approved">Approved</option><option value="draft">Drafts</option><option value="all">All records</option></select></label><label className="profile-field"><span>Search</span><input maxLength="120" value={filter.q} onChange={(e)=>setFilter((current)=>({...current,q:e.target.value}))} placeholder="Client, stream, recycler or record ID"/></label><button className="button button-green">Apply</button><button type="button" className="button button-outline" onClick={()=>{const cleared={status:'all',q:''};setFilter(cleared);load(cleared)}}>Clear</button></form>
      {loading?<div className="waste-empty">Loading Form 5 submissions…</div>:records.length?<div className="statutory-list">{records.map((item)=><article className="statutory-card admin-statutory-card" key={item.id}><div className="statutory-card-main"><div><span className="eyebrow">RECORD #{item.id} · VERSION {item.version} · {item.evidenceDate}</span><h3>{item.clientName} · {item.categoryName}</h3><p>{kg(item.quantityKg)} transferred to <b>{item.recyclerName}</b></p><p>{item.clientEmail}{item.weighbridgeSlipNumber?` · Slip ${item.weighbridgeSlipNumber}`:''}{item.gstInvoiceNumber?` · GST ${item.gstInvoiceNumber}`:''}</p>{Object.entries(item.customFields||{}).map(([key,value])=><small className="table-subline" key={key}>{key.replaceAll('_',' ')}: {String(value)}</small>)}{item.reviewRemarks&&<p className="statutory-review-note">Previous note: {item.reviewRemarks}</p>}</div><span className={`status-pill statutory-status status-${evidenceStatusClass(item.status)}`}>{item.status.replaceAll('_',' ')}</span></div><div className="form5-file-list">{item.files.map((file)=><a key={file.id} className="text-link" href={file.url}>Download {file.documentType?.replaceAll('_',' ')||'file'} · {file.originalName} ↗</a>)}</div>{item.status==='pending_review'&&<div className="statutory-review-form"><label className="profile-field"><span>Review note <small>Required when requesting changes</small></span><textarea rows="2" maxLength="1000" value={remarks[item.id]||''} onChange={(e)=>setRemarks((current)=>({...current,[item.id]:e.target.value}))}/></label><div><button className="button button-outline" disabled={busyId===item.id||!remarks[item.id]?.trim()} onClick={()=>review(item,'changes_requested')}>{busyId===item.id?'Saving…':'Request changes'}</button><button className="button button-green" disabled={busyId===item.id} onClick={()=>review(item,'approved')}>{busyId===item.id?'Saving…':'Approve evidence'} <Icon name="check" size={14}/></button></div></div>}</article>)}</div>:<div className="waste-empty waste-empty-full"><b>No matching Form 5 records</b><span>Client submissions will appear here after they submit supporting evidence.</span></div>}
    </section>
  </section>;
}

function ScopedStaffWorkspacePage() {
  const [access, setAccess] = useState(null); const [clients, setClients] = useState([]); const [facilities, setFacilities] = useState([]);
  const [facilityId, setFacilityId] = useState(''); const [movements, setMovements] = useState([]);
  const [reviewPickups, setReviewPickups] = useState([]); const [municipalSummary, setMunicipalSummary] = useState(null); const [reviewNotes, setReviewNotes] = useState({}); const [reviewBusy, setReviewBusy] = useState(null);
  const [assignmentPickups, setAssignmentPickups] = useState([]); const [assignmentDrivers, setAssignmentDrivers] = useState([]); const [assignmentForms, setAssignmentForms] = useState({}); const [assignmentBusy, setAssignmentBusy] = useState(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [ledgerLoading, setLedgerLoading] = useState(false); const [flash, setFlash] = useState(null);
  async function load() {
    setLoading(true); setError('');
    try {
      const result=(await apiGet('/api/v1/staff/me/access')).data; setAccess(result);
      const jobs=[];
      if(result.tabKeys.includes('client_records')) jobs.push(apiGet('/api/v1/staff/clients').then((response)=>setClients(response.data.clients||[])));
      if(result.tabKeys.includes('mrf_operations')&&result.role==='nagar_nigam') jobs.push(apiGet('/api/v1/staff/facilities').then((response)=>{const rows=response.data.facilities||[];setFacilities(rows);setFacilityId((current)=>rows.some((item)=>String(item.id)===current)?current:String(rows[0]?.id||''));}));
      else { setFacilities([]); setMovements([]); }
      if(result.tabKeys.includes('pickup_review')) jobs.push(apiGet('/api/v1/staff/pickup-reviews').then((response)=>setReviewPickups(response.data.pickups||[])));
      else setReviewPickups([]);
      if(result.tabKeys.includes('pickup_assignments')) jobs.push(apiGet('/api/v1/staff/pickup-assignments').then((response)=>{
        const rows=response.data.pickups||[]; setAssignmentPickups(rows); setAssignmentDrivers(response.data.drivers||[]);
        setAssignmentForms((current)=>Object.fromEntries(rows.map((pickup)=>[pickup.id,current[pickup.id]||{driverUserId:'',vehicleNumber:'',scheduledAt:pickup.desiredDate?`${String(pickup.desiredDate).slice(0,10)}T09:00`:''}])));
      }));
      else { setAssignmentPickups([]); setAssignmentDrivers([]); }
      if(result.tabKeys.includes('municipal_reports')) jobs.push(apiGet('/api/v1/staff/municipal-summary').then((response)=>setMunicipalSummary(response.data)));
      else setMunicipalSummary(null);
      await Promise.all(jobs);
    } catch(caught){setError(caught.message)} finally{setLoading(false)}
  }
  useEffect(()=>{load()},[]);
  useEffect(()=>{
    if(!access?.tabKeys.includes('mrf_operations')||!facilityId)return;
    setLedgerLoading(true);setError('');
    apiGet(`/api/v1/staff/facilities/${facilityId}/movements`).then((response)=>setMovements(response.data.movements||[])).catch((caught)=>setError(caught.message)).finally(()=>setLedgerLoading(false));
  },[access,facilityId]);
  async function reviewPickup(pickupId, decision) {
    setReviewBusy(pickupId); setError('');
    try {
      const response=await apiMutate(`/api/v1/staff/pickup-reviews/${pickupId}`,'PATCH',{decision,revision: Number(reviewPickups.find(p => p.id === pickupId)?.revision) || undefined,remarks:reviewNotes[pickupId]||''});
      setReviewPickups((items)=>items.filter((item)=>item.id!==pickupId));
      setReviewNotes((items)=>{const next={...items};delete next[pickupId];return next;});
      setFlash({type:'success',text:response.message});
    } catch(caught){setError(caught.message)} finally{setReviewBusy(null)}
  }
  async function assignPickup(pickupId) {
    const form=assignmentForms[pickupId]||{}; setAssignmentBusy(pickupId); setError('');
    try {
      const response=await apiMutate(`/api/v1/staff/pickup-assignments/${pickupId}`,'PATCH',{
        driverUserId:Number(form.driverUserId), vehicleNumber:form.vehicleNumber,
        scheduledAt:form.scheduledAt?`${form.scheduledAt}:00+05:30`:''
      });
      setAssignmentPickups((rows)=>rows.filter((row)=>row.id!==pickupId));
      setFlash({type:'success',text:response.message});
    } catch(caught){setError(caught.message)} finally{setAssignmentBusy(null)}
  }
  const noScopes=access&&access.tabKeys.length===0;
  return <section className="insight-page"><div className="page-title-row"><div><div className="eyebrow">SCOPED STAFF / OPERATIONS</div><h1>Assigned workspace<span className="title-period">.</span></h1><p>Only clients, facilities and sections assigned by an administrator are available here.</p></div><button className="button button-outline" onClick={load} disabled={loading}>Refresh access</button></div>
    {flash&&<Flash flash={flash} onDismiss={()=>setFlash(null)}/>} {error&&<Flash flash={{type:'error',text:error}} onDismiss={()=>setError('')}/>}
    {loading?<div className="waste-empty">Loading your assigned scopes…</div>:noScopes?<div className="waste-empty waste-empty-full"><b>No workspace sections assigned</b><span>Ask your organization administrator to assign a client or facility scope and an access section.</span></div>:<>
      <div className="overview-stats-grid">{access.tabKeys.includes('client_records')&&<article className="overview-stat"><span>ASSIGNED CLIENTS</span><b>{clients.length}</b><small>Client records in your scope</small></article>}{access.tabKeys.includes('mrf_operations')&&<article className="overview-stat"><span>ASSIGNED FACILITIES</span><b>{facilities.length}</b><small>MRF ledgers in your scope</small></article>}{access.tabKeys.includes('pickup_assignments')&&<article className="overview-stat"><span>PICKUPS TO ASSIGN</span><b>{assignmentPickups.length}</b><small>New requests from assigned clients</small></article>}{access.tabKeys.includes('pickup_review')&&<article className="overview-stat"><span>PICKUPS TO REVIEW</span><b>{reviewPickups.length}</b><small>Only assigned organizations</small></article>}{access.tabKeys.includes('municipal_reports')&&<article className="overview-stat"><span>SCOPED CLIENTS</span><b>{municipalSummary?.clients?.length ?? '—'}</b><small>Read-only reporting scope</small></article>}</div>
      {access.role==='supervisor' && access.tabKeys.includes('pickup_assignments') && <SupervisorLocations MapComponent={PickupMap}/>}
      {access.tabKeys.includes('pickup_assignments')&&<section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">SUPERVISOR / COLLECTION SCHEDULING</span><h2>Assign a collection</h2><p>Only new requests from clients assigned to this supervisor are available. Schedules are interpreted in India Standard Time.</p></div></div>{assignmentPickups.length?<div className="statutory-list">{assignmentPickups.map((pickup)=>{const form=assignmentForms[pickup.id]||{};return <article className="statutory-card" key={pickup.id}><div className="statutory-card-main"><div><span className="eyebrow">PICKUP #{pickup.id} · REQUESTED {new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(pickup.requestedAt))}</span><h3>{pickup.clientName}</h3><p>{pickup.sourceCount} measured source{pickup.sourceCount===1?'':'s'} · {kg(pickup.requestedKg)} requested{pickup.desiredDate?` · preferred ${String(pickup.desiredDate).slice(0,10)}`:''}</p></div><span className="status-pill status-pending">Awaiting assignment</span></div><form className="mrf-form" onSubmit={(event)=>{event.preventDefault();assignPickup(pickup.id)}}><label className="profile-field"><span>Active driver</span><select required value={form.driverUserId||''} onChange={(event)=>setAssignmentForms((current)=>({...current,[pickup.id]:{...current[pickup.id],driverUserId:event.target.value}}))}><option value="">Choose a driver</option>{assignmentDrivers.map((driver)=><option key={driver.id} value={driver.id}>{driver.name}</option>)}</select></label><label className="profile-field"><span>Vehicle number</span><input required minLength="2" maxLength="32" value={form.vehicleNumber||''} onChange={(event)=>setAssignmentForms((current)=>({...current,[pickup.id]:{...current[pickup.id],vehicleNumber:event.target.value}}))}/></label><label className="profile-field"><span>Scheduled collection · IST</span><input required type="datetime-local" value={form.scheduledAt||''} onChange={(event)=>setAssignmentForms((current)=>({...current,[pickup.id]:{...current[pickup.id],scheduledAt:event.target.value}}))}/></label><button className="button button-green" disabled={assignmentBusy===pickup.id||!assignmentDrivers.length}>{assignmentBusy===pickup.id?'Assigning…':'Assign driver and time'}</button></form></article>})}</div>:<div className="waste-empty">No new pickup requests are available in your assigned client scope.</div>}</section>}
      {access.tabKeys.includes('pickup_review')&&<section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">SUPERVISOR / PICKUP OPERATIONS</span><h2>Collection review queue</h2><p>Accept only complete, in-geofence and weight-matched submissions with photo evidence.</p></div></div>{reviewPickups.length?<div className="statutory-list">{reviewPickups.map((pickup)=><article className="statutory-card" key={pickup.id}><div className="statutory-card-main"><div><span className="eyebrow">PICKUP #{pickup.id} · {pickup.status.replaceAll('_',' ')}</span><h3>{pickup.client_name}</h3><p>{pickup.driver_name||'Driver'} · {pickup.vehicle_number||'Vehicle not recorded'} · {pickup.scheduled_at?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(pickup.scheduled_at)):'Schedule unavailable'}</p><p>Requested {kg(pickup.requestedKg)} · collected {kg(pickup.collectedKg)} · GPS {pickup.gps_check} · {pickup.photoCount} photo(s)</p><PickupTimeline id={pickup.id}/>{pickup.photoCount>0&&<PickupPhoto id={pickup.id} submitted/>}</div><span className={`status-pill ${pickup.review_status==='accepted'?'status-active':''}`}>{pickup.review_status}</span></div><label className="profile-field"><span>Review note</span><textarea rows="2" maxLength="1000" value={reviewNotes[pickup.id]||''} onChange={(event)=>setReviewNotes((items)=>({...items,[pickup.id]:event.target.value}))}/></label><div className="form-actions"><button type="button" className="button button-green" disabled={reviewBusy===pickup.id} onClick={()=>reviewPickup(pickup.id,'reviewed')}>Accept pickup</button><button type="button" className="button button-outline" disabled={reviewBusy===pickup.id||!(reviewNotes[pickup.id]||'').trim()} onClick={()=>reviewPickup(pickup.id,'exception')}>Flag exception</button><button type="button" className="button button-outline" disabled={reviewBusy===pickup.id||!reviewNotes[pickup.id]?.trim()} onClick={()=>reviewPickup(pickup.id,'correction')}>Request correction</button></div></article>)}</div>:<div className="waste-empty">No assigned pickup submissions need review.</div>}</section>}
      {access.tabKeys.includes('municipal_reports')&&municipalSummary&&<section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">MUNICIPAL / READ ONLY</span><h2>Scoped operations summary</h2><p>Measured Form 3 quantities and MRF stock for the clients and facilities assigned to this account.</p></div></div><h3>Measured client records</h3>{municipalSummary.clients.length?<div className="waste-table-wrap"><table className="client-table"><thead><tr><th>ORGANIZATION</th><th>MEASURED TOTAL</th><th>RECORDS</th></tr></thead><tbody>{municipalSummary.clients.map((client)=><tr key={client.id}><td>{client.company_name||client.name}</td><td>{kg(client.measuredKg)}</td><td>{client.logCount}</td></tr>)}</tbody></table></div>:<div className="waste-empty">No clients are assigned to this municipal account.</div>}<h3>Facility stock position</h3>{municipalSummary.facilities.length?<div className="waste-table-wrap"><table className="client-table"><thead><tr><th>FACILITY</th><th>WASTE STREAM</th><th>ON HAND</th></tr></thead><tbody>{municipalSummary.facilities.map((row,index)=><tr key={`${row.id}-${row.categoryId||'none'}-${index}`}><td>{row.facilityName}</td><td>{row.categoryName||'No categorized movement'}</td><td>{kg(row.stockKg)}</td></tr>)}</tbody></table></div>:<div className="waste-empty">No facilities are assigned to this municipal account.</div>}</section>}
      {access.tabKeys.includes('client_records')&&<section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">AUTHORIZED CLIENT SCOPE</span><h2>Client directory</h2><p>Read-only organization details for assigned accounts.</p></div></div>{clients.length?<div className="waste-table-wrap"><table className="client-table"><thead><tr><th>CLIENT</th><th>ORGANIZATION</th><th>PROFILE STATUS</th><th>ACCESS</th><th>REGISTERED</th></tr></thead><tbody>{clients.map((client)=><tr key={client.id}><td><b>{client.name}</b><small className="table-subline">{client.email}</small></td><td>{client.company_name||'Profile not submitted'}</td><td>{client.onboarding_status?.replaceAll('_',' ')||'—'}</td><td>{client.status}</td><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(client.created_at))}</td></tr>)}</tbody></table></div>:<div className="waste-empty">No assigned client records are available.</div>}</section>}
      {access.tabKeys.includes('mrf_operations')&&access.role==='supervisor'&&<AdminMrfPage supervisor onSupervisorData={(data)=>setFacilities(data.facilities||[])}/>}
      {access.tabKeys.includes('mrf_operations')&&access.role==='nagar_nigam'&&<section className="statutory-admin-section"><div className="waste-toolbar"><div><span className="eyebrow">AUTHORIZED FACILITY SCOPE</span><h2>MRF movement ledger</h2><p>Read-only stock movements for the facility selected below.</p></div><label className="statutory-filter"><span className="sr-only">Facility in scope</span><select value={facilityId} onChange={(e)=>setFacilityId(e.target.value)}><option value="">Choose facility</option>{facilities.map((facility)=><option key={facility.id} value={facility.id}>{facility.facilityName}</option>)}</select></label></div>{ledgerLoading?<div className="waste-empty">Loading scoped inventory…</div>:movements.length?<div className="waste-table-wrap"><table className="client-table"><thead><tr><th>TIME (IST)</th><th>STREAM</th><th>MOVEMENT</th><th>QUANTITY</th></tr></thead><tbody>{movements.map((movement)=><tr key={movement.id}><td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(movement.createdAt))}</td><td>{movement.categoryName}</td><td>{movement.movementType.replaceAll('_',' ')}</td><td>{kg(movement.quantityKg)}</td></tr>)}</tbody></table></div>:<div className="waste-empty">No stock movements are available for this facility.</div>}</section>}
    </>}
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
    <Route path="/forgot-password" element={<AccountRecoveryPage mode="request"/>}/>
    <Route path="/reset-password" element={<AccountRecoveryPage mode="reset"/>}/>
    <Route path="/verify-email" element={<AccountRecoveryPage mode="verify"/>}/>
    <Route path="/dashboard" element={<Protected client><DashboardPage/></Protected>}/>
    <Route path="/client/profile" element={<Protected client><ClientProfilePage/></Protected>}/>
    <Route path="/client/waste-disclosures" element={<Protected client><ClientWasteDisclosuresPage/></Protected>}/>
    <Route path="/admin/bags" element={<Protected admin><BagRegister admin/></Protected>}/>
    <Route path="/client/bags" element={<Protected client><BagRegister/></Protected>}/>
    <Route path="/client/daily-waste-logs" element={<Protected client><ClientDailyWasteLogsPage/></Protected>}/>
    <Route path="/client/documents" element={<Protected client><ClientStatutoryDocumentsPage/></Protected>}/>
    <Route path="/client/evidence" element={<Protected client><ClientDocumentaryEvidencePage/></Protected>}/>
    <Route path="/" element={loading ? <div className="page-loading"><span className="spinner spinner-dark"/> Opening your workspace…</div> : user ? <Navigate to={homeForRole(user.role)} replace/> : <Navigate to="/login" replace/>}/>
    <Route path="/admin" element={<Protected admin><AdminDashboard/></Protected>}/>
    <Route path="/admin/clients" element={<Protected admin><ClientDirectory/></Protected>}/>
    <Route path="/admin/drivers" element={<Protected admin><AdminDriversPage/></Protected>}/>
    <Route path="/admin/staff-access" element={<Protected admin><AdminStaffAccessPage/></Protected>}/>
    <Route path="/admin/clients/:id" element={<Protected admin><ClientDetail/></Protected>}/>
    <Route path="/admin/daily-waste-logs" element={<Protected admin><AdminDailyWasteLogsPage/></Protected>}/>
    <Route path="/admin/pickup-tracking" element={<Protected admin><AdminPickupTrackingPage/></Protected>}/>
    <Route path="/admin/mrf" element={<Protected admin><AdminMrfPage/></Protected>}/>
    <Route path="/admin/reports" element={<Protected admin><AdminReportsPage/></Protected>}/>
    <Route path="/admin/compliance" element={<Protected admin><AdminCompliancePage/></Protected>}/>
    <Route path="/admin/evidence" element={<Protected admin><AdminEvidencePage/></Protected>}/>
    <Route path="/admin/audit" element={<Protected admin><AdminAuditPage/></Protected>}/>
    <Route path="/admin/documents" element={<Protected admin><AdminStatutoryDocumentsPage/></Protected>}/>
    <Route path="/admin/documentary-evidence" element={<Protected admin><AdminDocumentaryEvidencePage/></Protected>}/>
    <Route path="/driver/pickups" element={<Protected role="driver"><DriverPickupsPage/></Protected>}/>
    <Route path="/staff/workspace" element={<Protected role={['supervisor','nagar_nigam']}><ScopedStaffWorkspacePage/></Protected>}/>
    <Route path="/admin/waste/reviews" element={<Protected admin><AdminWasteReviewsPage/></Protected>}/>
    <Route path="/admin/waste/settings" element={<Protected admin><AdminWasteSettingsPage/></Protected>}/>
    <Route path="*" element={<Protected><NotFound/></Protected>}/>
  </Routes></AuthContext.Provider>;
}
