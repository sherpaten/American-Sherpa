import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '../styles/admin.css';
import { AdminMusic, AdminMessages } from '../components/AdminCommunity';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
const TOKEN_KEY = 'riptides_admin_token';

async function apiRequest(path, { token, ...options } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    if (response.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY);
    }
    throw new Error(data.message || 'Something went wrong. Please try again.');
  }
  return data;
}

function Icon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  const paths = {
    wave: <><path d="M2 12c2.5-4 5-4 7.5 0s5 4 7.5 0 5-4 7 0" /><path d="M2 18c2.5-4 5-4 7.5 0s5 4 7.5 0 5-4 7 0" /></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></>,
    refresh: <><path d="M20 7v5h-5" /><path d="M4 17v-5h5" /><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m18 6-12 12M6 6l12 12" />,
    plus: <path d="M12 5v14M5 12h14" />,
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></>,
  };
  return <svg {...common}>{paths[name] || null}</svg>;
}

function StatusPill({ value }) {
  const label = String(value || 'unknown').replaceAll('_', ' ');
  return <span className={`admin-status status-${String(value || '').toLowerCase()}`}>{label}</span>;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function money(amount, currency = 'USD') {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(amount || 0));
}

function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onLogin(email, password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-login-shell">
      <div className="admin-login-card">
        <div className="admin-brand-mark"><Icon name="wave" size={28} /></div>
        <p className="admin-eyebrow">RIPTIDES COCKTAILS & GRILL</p>
        <h1>Welcome back</h1>
        <p className="admin-muted">Sign in to your secure membership workspace.</p>
        <form onSubmit={submit} className="admin-form">
          <label htmlFor="admin-email">Email address</label>
          <input id="admin-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@riptides.com" />
          <label htmlFor="admin-password">Password</label>
          <input id="admin-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" />
          {error && <p className="admin-alert" role="alert">{error}</p>}
          <button className="admin-primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <Icon name="arrow" /></button>
        </form>
        <p className="admin-login-foot"><Icon name="shield" size={15} /> Protected staff and administrator access</p>
      </div>
    </main>
  );
}

function MemberDetails({ member, token, user, onClose, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [issuedAccessCode, setIssuedAccessCode] = useState('');
  const isAdmin = user.role === 'admin';
  const payments = member.payments || [];

  async function perform(path, body, successMessage) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(path, { token, method: 'POST', body: JSON.stringify(body || {}) });
      setNotice(successMessage);
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function issueAccessCode() {
    if (!window.confirm('Have you verified the member\'s identity? Issuing a one-time password setup code revokes their old credentials and sessions. The new code expires in 30 minutes.')) return;
    setBusy(true); setError(''); setNotice(''); setIssuedAccessCode('');
    try {
      const data = await apiRequest('/api/members/' + member._id + '/access-code', { token, method: 'POST', body: JSON.stringify({}) });
      setIssuedAccessCode(data.setupCode);
      setNotice(data.message);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const canAcceptPayment = !['cancelled', 'cancellation_scheduled'].includes(member.subscription?.status);
  return createPortal((
    <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="admin-member-modal" role="dialog" aria-modal="true" aria-labelledby="member-dialog-title">
        <div className="admin-modal-head">
          <div><p className="admin-eyebrow">MEMBER RECORD</p><h2 id="member-dialog-title">{member.fullName}</h2><span className="admin-muted">{member.membershipId}</span></div>
          <button className="admin-icon-button" onClick={onClose} aria-label="Close member details"><Icon name="close" /></button>
        </div>
        {error && <p className="admin-alert">{error}</p>}
        {notice && <p className="admin-success">{notice}</p>}
        <div className="admin-detail-grid">
          <div><span>Email</span><strong>{member.email}</strong></div>
          <div><span>Phone</span><strong>{member.phone || '—'}</strong></div>
          <div><span>Plan</span><strong>{member.plan?.name || '—'}</strong></div>
          <div><span>Monthly price</span><strong>{money(member.plan?.monthlyPrice, member.plan?.currency)}</strong></div>
          <div><span>Member status</span><StatusPill value={member.status} /></div>
          <div><span>Payment status</span><StatusPill value={member.paymentStatus} /></div>
          <div><span>Joined</span><strong>{formatDate(member.createdAt)}</strong></div>
          <div><span>Membership ends</span><strong>{formatDate(member.subscription?.currentPeriodEnd || member.expiryDate)}</strong></div>
        </div>
        {member.subscription?.status === 'cancellation_scheduled' && <div className="admin-success"><strong>Cancellation scheduled</strong><p className="mt-1">Effective: {formatDate(member.subscription?.cancellationEffectiveAt)}</p><p>Requested by: {member.subscription?.cancellationRequestedBy || 'Administrator'}</p>{member.subscription?.cancellationReason && <p>Reason: {member.subscription.cancellationReason}</p>}</div>}
        <div className="admin-section-title"><div><h3>Payment history</h3><p className="admin-muted">Record and confirm payments before activation or renewal.</p></div></div>
        {payments.length ? (
          <div className="admin-payment-list">
            {payments.map((payment) => (
              <div className="admin-payment-row" key={payment._id}>
                <div><strong>{money(payment.amount, payment.currency)}</strong><span>{payment.method} · {payment.purpose} · {formatDate(payment.recordedAt)}</span><span>Recorded by {payment.recordedByName || 'Account'}</span>{payment.confirmedAt && <span>Confirmed by {payment.confirmedByName || 'Account'} · {formatDate(payment.confirmedAt)}</span>}{payment.appliedAt && <span>Applied by {payment.appliedByName || 'Account'} · {formatDate(payment.appliedAt)}</span>}</div>
                <div className="admin-payment-actions"><StatusPill value={payment.status} />
                  {isAdmin && payment.status === 'pending_confirmation' && <button className="admin-small-button" disabled={busy} onClick={() => perform(`/api/members/${member._id}/payments/${payment._id}/confirm`, {}, 'Payment confirmed.')}>Confirm</button>}
                  {isAdmin && payment.status === 'confirmed' && !payment.appliedAt && ['pending_payment', 'expired'].includes(member.subscription?.status) && <button className="admin-small-button" disabled={busy} onClick={() => perform(`/api/members/${member._id}/activate`, { paymentId: payment._id }, 'Membership activated.')}>Activate</button>}
                  {isAdmin && payment.status === 'confirmed' && !payment.appliedAt && member.subscription?.status === 'active' && !member.subscription?.cancellationRequestedAt && <button className="admin-small-button" disabled={busy} onClick={() => perform(`/api/members/${member._id}/renew`, { paymentId: payment._id }, 'Membership renewed.')}>Apply renewal</button>}
                </div>
              </div>
            ))}
          </div>
        ) : <p className="admin-empty-inline">No payments have been recorded yet.</p>}
        {issuedAccessCode && <div className="admin-success"><strong>One-time password setup code:</strong><p className="mt-2 font-mono text-xl tracking-widest">{issuedAccessCode}</p><button className="admin-small-button mt-2" onClick={() => navigator.clipboard?.writeText(issuedAccessCode)}>Copy code</button><p className="mt-2 text-xs">Share securely with the verified member. The code expires in 30 minutes. They must use Set up / reset with a code on the member portal.</p></div>}
        <div className="admin-modal-actions">
          {isAdmin && <button className="admin-secondary-button" disabled={busy} onClick={issueAccessCode}>Issue password setup / reset code</button>}
          {isAdmin && canAcceptPayment && <button className="admin-secondary-button" disabled={busy} onClick={() => perform(`/api/members/${member._id}/payments`, { method: 'cash' }, 'Cash payment recorded and awaiting Admin confirmation.')}>Record cash payment</button>}
          {isAdmin && canAcceptPayment && <button className="admin-secondary-button" disabled={busy} onClick={() => perform(`/api/members/${member._id}/payments`, { method: 'online' }, 'Online payment recorded and awaiting Admin confirmation.')}>Record online payment</button>}
          {isAdmin && member.subscription?.status === 'active' && !member.subscription?.cancellationRequestedAt && <button className="admin-danger-button" disabled={busy} onClick={() => { if (window.confirm('Schedule cancellation for this membership?')) perform(`/api/members/${member._id}/cancel`, {}, 'Cancellation has been scheduled.'); }}>Schedule cancellation</button>}
          {isAdmin && member.subscription?.status === 'cancellation_scheduled' && <button className="admin-secondary-button" disabled={busy} onClick={() => { if (window.confirm('Reverse the scheduled cancellation? The membership will remain active through its paid period.')) perform(`/api/members/${member._id}/cancel/reverse`, {}, 'Scheduled cancellation reversed.'); }}>Reverse scheduled cancellation</button>}
        </div>
        {busy && <p className="admin-muted admin-busy-note">Saving changes…</p>}
        <p className="admin-permission-note">Administrator access: member records, payment confirmation, activation, renewal and cancellation controls. Staff access is limited to membership verification.</p>
      </section>
    </div>
  ), document.body);
}

function StaffDialog({ token, onClose }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await apiRequest('/api/auth/staff', { token, method: 'POST', body: JSON.stringify({ name, email, password }) });
      setSuccess('Staff account created successfully.');
      setName(''); setEmail(''); setPassword('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return createPortal((
    <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="admin-staff-modal" role="dialog" aria-modal="true" aria-labelledby="staff-dialog-title">
        <div className="admin-modal-head"><div><p className="admin-eyebrow">TEAM ACCESS</p><h2 id="staff-dialog-title">Add a staff account</h2></div><button className="admin-icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <form className="admin-form" onSubmit={submit}>
          <label htmlFor="staff-name">Full name</label><input id="staff-name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
          <label htmlFor="staff-email">Email address</label><input id="staff-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          <label htmlFor="staff-password">Temporary password</label><input id="staff-password" type="password" required minLength={12} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          <p className="admin-muted">Use at least 12 characters. Share the temporary password securely.</p>
          {error && <p className="admin-alert">{error}</p>}{success && <p className="admin-success">{success}</p>}
          <button className="admin-primary-button" disabled={busy}>{busy ? 'Creating…' : 'Create staff account'} <Icon name="arrow" /></button>
        </form>
      </section>
    </div>
  ), document.body);
}

function StaffVerification({ token, user, onLogout, onBack }) {
  const [email, setEmail] = useState('');
  const [member, setMember] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const scannerRef = useRef(null);

  async function verifyByEmail(event) {
    event.preventDefault();
    const identifier = email.trim().toLowerCase();
    if (!identifier) return;
    setBusy(true); setError(''); setMember(null);
    try {
      const data = await apiRequest(`/api/members/verify/${encodeURIComponent(identifier)}`, { token });
      setMember(data.member);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const verifyQr = useCallback(async (qrToken) => {
    setScanning(false);
    setBusy(true); setError(''); setMember(null); setCameraError('');
    try {
      const data = await apiRequest('/api/members/verify-qr', {
        token,
        method: 'POST',
        body: JSON.stringify({ qrToken }),
      });
      setMember(data.member);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }, [token]);

  useEffect(() => {
    if (!scanning) {
      const currentScanner = scannerRef.current;
      if (currentScanner?.isScanning) {
        currentScanner.stop().then(() => currentScanner.clear()).catch(() => {});
      }
      return undefined;
    }

    let cancelled = false;
    let scanner = null;
    async function loadScannerLibrary() {
      if (window.Html5Qrcode) return;
      await new Promise((resolve, reject) => {
        let script = document.querySelector('script[data-riptides-scanner-library]');
        if (script) {
          script.addEventListener('load', resolve, { once: true });
          script.addEventListener('error', reject, { once: true });
          return;
        }
        script = document.createElement('script');
        script.src = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
        script.async = true;
        script.dataset.riptidesScannerLibrary = 'true';
        script.onload = resolve;
        script.onerror = () => reject(new Error('The QR scanner could not load. Check your internet connection and try again.'));
        document.head.appendChild(script);
      });
    }

    async function startScanner() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera access is unavailable. Open the staff dashboard over HTTPS on a supported phone or tablet.');
        }
        await loadScannerLibrary();
        if (cancelled) return;
        scanner = new window.Html5Qrcode('riptides-qr-reader');
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 }, aspectRatio: 1 },
          (decodedText) => {
            if (cancelled) return;
            cancelled = true;
            scanner.stop().then(() => scanner.clear()).catch(() => {});
            verifyQr(decodedText);
          },
          () => {}
        );
      } catch (err) {
        if (!cancelled) {
          setCameraError(err.message || 'Unable to start the camera. Check camera permissions.');
          setScanning(false);
        }
      }
    }
    startScanner();
    return () => {
      cancelled = true;
      if (scanner?.isScanning) {
        scanner.stop().then(() => scanner.clear()).catch(() => {});
      }
    };
  }, [scanning, verifyQr]);

  return (
    <div className="admin-app">
      <aside className="admin-sidebar">
        <a className="admin-sidebar-brand" href="/admin"><span className="admin-brand-mark"><Icon name="wave" size={25} /></span><span>RIPTIDES<small>MEMBERSHIP CHECK</small></span></a>
        <div className="admin-sidebar-bottom"><div className="admin-user-avatar">{(user.name || 'S').slice(0, 1).toUpperCase()}</div><div className="admin-user-meta"><strong>{user.name}</strong><span>Staff</span></div><button className="admin-icon-button admin-logout" onClick={onLogout} title="Sign out" aria-label="Sign out"><Icon name="logout" /></button></div>
      </aside>
      <main className="admin-main">
        <header className="admin-topbar"><div><span className="admin-breadcrumb">Workspace /</span><strong>Membership verification</strong></div><div className="admin-top-actions"><button type="button" className="admin-secondary-button" onClick={onBack}>Back to member operations</button><span className="admin-role-tag"><Icon name="shield" size={14} /> Staff</span></div></header>
        <div className="admin-content">
          <div className="admin-page-heading"><div><p className="admin-eyebrow">STAFF TOOL</p><h1>Verify membership</h1><p className="admin-muted">Scan the member's personal QR code with this device's camera to check their live membership status.</p></div></div>
          <section className="admin-table-card admin-verify-card">
            <div className="admin-table-heading"><div><h2>Scan member QR code</h2><p className="admin-muted">Allow camera access, then point the rear camera at the member's QR code.</p></div></div>
            {!scanning ? (
              <button className="admin-primary-button" type="button" onClick={() => { setMember(null); setError(''); setCameraError(''); setScanning(true); }}> <Icon name="search" /> Scan Member QR</button>
            ) : (
              <div className="mt-4 max-w-xl">
                <div id="riptides-qr-reader" className="w-full max-w-xl overflow-hidden rounded-2xl bg-black" aria-label="Camera preview for scanning membership QR code" />
                <p className="mt-2 text-sm text-slate-600">Hold the QR code steady inside the camera view.</p>
                <button type="button" className="admin-secondary-button mt-3" onClick={() => setScanning(false)}>Stop camera</button>
              </div>
            )}
            {cameraError && <p className="admin-alert admin-verify-result">{cameraError}</p>}
            <div className="mt-6 border-t border-slate-200 pt-5">
              <h3 className="font-bold">Alternative: verify by email</h3>
              <form className="admin-verify-form" onSubmit={verifyByEmail}>
                <label htmlFor="staff-member-email">Member email address</label>
                <div className="admin-verify-input-row"><input id="staff-member-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Enter customer email address" autoComplete="email" required /><button className="admin-primary-button" disabled={busy}>{busy ? 'Checking…' : 'Verify by email'}</button></div>
              </form>
            </div>
            {error && <p className="admin-alert admin-verify-result" role="alert">{error}</p>}
            {member && <div className={member.isActive ? 'admin-verify-result admin-verify-active' : 'admin-verify-result admin-verify-inactive'}>
              <div className="admin-verify-result-head"><strong>{member.isActive ? 'Membership is active' : 'Membership is not active'}</strong><StatusPill value={member.status} /></div>
              <div className="admin-verify-details"><div><span>Member</span><strong>{member.fullName}</strong></div><div><span>Membership ID</span><strong>{member.membershipId || '—'}</strong></div><div><span>Plan</span><strong>{member.plan?.name || '—'}</strong></div><div><span>Payment status</span><strong>{member.paymentStatus || '—'}</strong></div><div><span>Valid through</span><strong>{formatDate(member.currentPeriodEnd)}</strong></div>
              {member.cancellationEffectiveAt && <div><span>Cancellation effective</span><strong>{formatDate(member.cancellationEffectiveAt)}</strong></div>}</div>
              <p>{member.isActive ? 'This membership is currently valid. The customer may use the membership benefits.' : 'Do not apply membership benefits until payment and membership status are confirmed.'}</p>
              <button type="button" className="admin-secondary-button mt-3" onClick={() => { setMember(null); setError(''); }}>Scan another member</button>
            </div>}
          </section>
          <p className="admin-footer-note"><Icon name="shield" size={14} /> QR verification checks the live member record. Staff can verify status only; member account and payment controls remain restricted.</p>
        </div>
      </main>
    </div>
  );
}

function StaffManagementDialog({ token, onClose }) {
  const [staff, setStaff] = useState([]);
  const [busy, setBusy] = useState(true);
  const [workingId, setWorkingId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setBusy(true); setError('');
    try { const data = await apiRequest('/api/auth/staff', { token }); setStaff(data.staff || []); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  async function toggle(account) {
    const next = !account.isActive;
    if (!window.confirm(`${next ? 'Enable' : 'Disable'} staff access for ${account.name}?`)) return;
    setWorkingId(account.id); setError('');
    try {
      await apiRequest(`/api/auth/staff/${account.id}/status`, { token, method: 'PATCH', body: JSON.stringify({ isActive: next }) });
      await load();
    } catch (err) { setError(err.message); }
    finally { setWorkingId(''); }
  }

  return createPortal((
    <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="admin-staff-modal" role="dialog" aria-modal="true" aria-labelledby="staff-manage-title">
        <div className="admin-modal-head"><div><p className="admin-eyebrow">TEAM ACCESS</p><h2 id="staff-manage-title">Manage staff accounts</h2></div><button className="admin-icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        {error && <p className="admin-alert">{error}</p>}
        {busy ? <p className="admin-muted">Loading staff accounts…</p> : staff.length ? <div className="admin-staff-list">{staff.map((account) => <div className="admin-staff-row" key={account.id}><div><strong>{account.name}</strong><span>{account.email}</span><small>Last login: {formatDate(account.lastLoginAt)}</small></div><div><StatusPill value={account.isActive ? 'active' : 'suspended'} /><button className={account.isActive ? 'admin-danger-button' : 'admin-small-button'} disabled={workingId === account.id} onClick={() => toggle(account)}>{workingId === account.id ? 'Saving…' : account.isActive ? 'Disable' : 'Enable'}</button></div></div>)}</div> : <p className="admin-empty-inline">No staff accounts have been created yet.</p>}
        <div className="admin-modal-actions"><button className="admin-secondary-button" onClick={load} disabled={busy}>Refresh staff list</button></div>
      </section>
    </div>
  ), document.body);
}

function Dashboard({ token, user, onLogout }) {
  const [workspace, setWorkspace] = useState('members');
  const [members, setMembers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [selectedMember, setSelectedMember] = useState(null);
  const [showStaff, setShowStaff] = useState(false);
  const [showStaffManagement, setShowStaffManagement] = useState(false);
  const [summary, setSummary] = useState({ total: 0, active: 0, pending: 0, expired: 0, cancelled: 0, cancellation_scheduled: 0, suspended: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadMembers = useCallback(async (page = 1, quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: '100' });
      if (search) params.set('search', search);
      if (status) params.set('status', status);
      const data = await apiRequest(`/api/members?${params.toString()}`, { token });
      setMembers(data.members || []);
      setPagination(data.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, search, status]);

  useEffect(() => { loadMembers(1); }, [loadMembers]);

  const loadSummary = useCallback(async () => {
    try { const data = await apiRequest('/api/members/summary', { token }); setSummary(data.summary); }
    catch (err) { setError(err.message); }
  }, [token]);

  useEffect(() => { loadSummary(); }, [loadSummary]);

  async function openMember(item) {
    setError('');
    try {
      const data = await apiRequest(`/api/members/${item._id}`, { token });
      setSelectedMember(data.member);
    } catch (err) { setError(err.message); }
  }

  async function refreshSelected() {
    await Promise.all([loadSummary(), loadMembers(pagination.page, true)]);
    if (selectedMember?._id) {
      const data = await apiRequest(`/api/members/${selectedMember._id}`, { token });
      setSelectedMember(data.member);
    }
  }

  function applySearch(event) {
    event.preventDefault();
    setSearch(searchInput.trim());
  }

  return (
    <div className="admin-app">
      <aside className="admin-sidebar">
        <a className="admin-sidebar-brand" href="/admin"><span className="admin-brand-mark"><Icon name="wave" size={25} /></span><span>RIPTIDES<small>MEMBERSHIP ADMIN</small></span></a>
        <div className="admin-side-label">WORKSPACE</div>
        <div className="admin-side-link active"><Icon name={workspace === 'music' ? 'calendar' : workspace === 'messages' ? 'arrow' : 'users'} /> {workspace === 'music' ? 'Music schedule' : workspace === 'messages' ? 'Member inbox' : 'Memberships'}</div>
        <div className="admin-sidebar-bottom"><div className="admin-user-avatar">{(user.name || 'R').slice(0, 1).toUpperCase()}</div><div className="admin-user-meta"><strong>{user.name}</strong><span>{user.role}</span></div><button className="admin-icon-button admin-logout" onClick={onLogout} title="Sign out" aria-label="Sign out"><Icon name="logout" /></button></div>
      </aside>
      <main className="admin-main">
        <header className="admin-topbar"><div><span className="admin-breadcrumb">Workspace /</span><strong>{workspace === 'music' ? 'Music schedule' : workspace === 'messages' ? 'Member inbox' : 'Memberships'}</strong></div><div className="admin-top-actions"><span className="admin-role-tag"><Icon name="shield" size={14} /> {user.role}</span>{workspace === 'members' && <button className="admin-secondary-button admin-refresh" onClick={() => Promise.all([loadSummary(), loadMembers(pagination.page, true)])} disabled={refreshing}><Icon name="refresh" size={16} /> {refreshing ? 'Refreshing' : 'Refresh'}</button>}</div></header>
        <div className="admin-content">
          {user.role === 'admin' && <nav aria-label="Admin workspace" className="mb-5 flex flex-wrap gap-2">
            {[['members', 'Memberships'], ['music', 'Music schedule'], ['messages', 'Member inbox']].map(([key, label]) => <button key={key} aria-pressed={workspace === key} onClick={() => setWorkspace(key)} className={(workspace === key ? 'bg-[#007f95] text-white' : 'border border-slate-300 bg-white text-[#123342]') + ' rounded-xl px-4 py-3 text-base font-bold'}>{label}</button>)}
          </nav>}
          {workspace === 'music' ? <AdminMusic token={token} request={apiRequest} /> : workspace === 'messages' ? <AdminMessages token={token} request={apiRequest} /> : <>
          <div className="admin-page-heading"><div><p className="admin-eyebrow">OVERVIEW</p><h1>Memberships</h1><p className="admin-muted">Manage member records, payments and access status.</p></div>{user.role === 'admin' && <div className="admin-heading-actions"><button className="admin-secondary-button" onClick={() => setShowStaffManagement(true)}>Manage staff</button><button className="admin-primary-button admin-add-staff" onClick={() => setShowStaff(true)}><Icon name="plus" /> Add staff</button></div>}</div>
          <div className="admin-stats-grid">
            <article className="admin-stat-card"><span>Total members</span><strong>{summary.total}</strong><small>All membership records</small></article>
            <article className="admin-stat-card"><span>Active</span><strong>{summary.active}</strong><small>Currently valid</small></article>
            <article className="admin-stat-card"><span>Pending</span><strong>{summary.pending}</strong><small>Awaiting payment or review</small></article>
            <article className="admin-stat-card"><span>Cancellation scheduled</span><strong>{summary.cancellation_scheduled}</strong><small>Still valid until end date</small></article>
            <article className="admin-stat-card"><span>Expired</span><strong>{summary.expired}</strong><small>Membership period ended</small></article>
            <article className="admin-stat-card"><span>Cancelled / suspended</span><strong>{summary.cancelled + summary.suspended}</strong><small>Access not active</small></article>
          </div>
          <section className="admin-table-card">
            <div className="admin-table-heading"><div><h2>Member directory</h2><p className="admin-muted">{pagination.total} records found</p></div><form className="admin-search-form" onSubmit={applySearch}><div className="admin-search-box"><Icon name="search" size={17} /><input aria-label="Search members" placeholder="Search name, email or ID" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} /></div><select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="pending">Pending</option><option value="expired">Expired</option><option value="cancellation_scheduled">Cancellation scheduled</option><option value="cancelled">Cancelled</option><option value="suspended">Suspended</option></select><button className="admin-secondary-button" type="submit">Search</button></form></div>
            {error && <p className="admin-alert admin-table-alert">{error}</p>}
            {loading ? <div className="admin-loading">Loading member records…</div> : members.length ? (
              <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Member</th><th>Membership ID</th><th>Plan</th><th>Status</th><th>Payment</th><th>Joined</th><th /></tr></thead><tbody>
                {members.map((member) => <tr key={member._id}><td><strong>{member.fullName}</strong><span>{member.email}</span></td><td className="admin-id-cell">{member.membershipId}</td><td>{member.plan?.name || '—'}</td><td><StatusPill value={member.status} /></td><td><StatusPill value={member.paymentStatus} /></td><td>{formatDate(member.createdAt)}</td><td><button className="admin-view-button" onClick={() => openMember(member)}>View <Icon name="arrow" size={15} /></button></td></tr>)}
              </tbody></table></div>
            ) : <div className="admin-empty"><Icon name="users" size={30} /><strong>No members found</strong><span>Try changing your search or status filter.</span></div>}
            <div className="admin-pagination"><span>Page {pagination.page || 1} of {Math.max(pagination.pages || 1, 1)}</span><div><button className="admin-secondary-button" disabled={loading || pagination.page <= 1} onClick={() => loadMembers(pagination.page - 1)}>Previous</button><button className="admin-secondary-button" disabled={loading || pagination.page >= pagination.pages} onClick={() => loadMembers(pagination.page + 1)}>Next</button></div></div>
          </section>
          <p className="admin-footer-note"><Icon name="shield" size={14} /> Member data is protected by role-based API access. Payment actions are recorded against the signed-in account.</p>
          </>}
        </div>
      </main>
      {selectedMember && <MemberDetails member={selectedMember} token={token} user={user} onClose={() => setSelectedMember(null)} onChanged={refreshSelected} />}
      {showStaff && <StaffDialog token={token} onClose={() => setShowStaff(false)} />}
      {showStaffManagement && <StaffManagementDialog token={token} onClose={() => setShowStaffManagement(false)} />}
    </div>
  );
}


function StaffWorkspace({ token, user, onLogout }) {
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [plans, setPlans] = useState([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [registration, setRegistration] = useState({ fullName: '', email: '', phone: '', planId: '' });
  const [edit, setEdit] = useState({ fullName: '', email: '', phone: '' });
  const [paymentMethod, setPaymentMethod] = useState('cash');

  useEffect(() => {
    apiRequest('/api/members/plans')
      .then((data) => setPlans(data.plans || []))
      .catch((err) => setError(err.message));
  }, []);

  async function searchMembers(event) {
    event?.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const params = new URLSearchParams({ search: query.trim(), limit: '50' });
      const data = await apiRequest('/api/members?' + params.toString(), { token });
      setMembers(data.members || []);
      setSelected(null);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function openMember(member) {
    setError(''); setNotice('');
    try {
      const data = await apiRequest('/api/members/' + member._id, { token });
      setSelected(data.member);
      setEdit({ fullName: data.member.fullName || '', email: data.member.email || '', phone: data.member.phone || '' });
    } catch (err) { setError(err.message); }
  }

  async function registerMember(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await apiRequest('/api/members/register-staff', { token, method: 'POST', body: JSON.stringify(registration) });
      setRegistration({ fullName: '', email: '', phone: '', planId: '' });
      await searchMembers();
      setNotice('Member registered. Membership ID: ' + data.member.membershipId + '. Share this one-time password setup code securely with the member (expires in 30 minutes): ' + data.member.setupCode);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function saveMember(event) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/members/' + selected._id, { token, method: 'PATCH', body: JSON.stringify(edit) });
      setNotice('Member details updated.');
      await openMember(selected);
      await searchMembers();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function deactivateMember() {
    if (!selected || !window.confirm('Deactivate this membership? The member and payment records will be retained.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/members/' + selected._id + '/deactivate', { token, method: 'POST' });
      setNotice('Membership deactivated. Records retained.');
      await searchMembers();
      setSelected(null);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function recordPayment() {
    if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const data = await apiRequest('/api/members/' + selected._id + '/payments', { token, method: 'POST', body: JSON.stringify({ method: paymentMethod }) });
      setNotice(data.message || 'Payment recorded.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (showQrScanner) return <StaffVerification token={token} user={user} onLogout={onLogout} onBack={() => setShowQrScanner(false)} />;

  return <div className="admin-app">
    <aside className="admin-sidebar">
      <a className="admin-sidebar-brand" href="/admin"><span className="admin-brand-mark"><Icon name="wave" size={25} /></span><span>RIPTIDES<small>STAFF WORKSPACE</small></span></a>
      <div className="admin-sidebar-bottom"><div className="admin-user-avatar">{(user.name || 'S').slice(0, 1).toUpperCase()}</div><div className="admin-user-meta"><strong>{user.name}</strong><span>Staff</span></div><button className="admin-icon-button admin-logout" onClick={onLogout} title="Sign out"><Icon name="logout" /></button></div>
    </aside>
    <main className="admin-main">
      <header className="admin-topbar"><div><span className="admin-breadcrumb">Workspace /</span><strong>Member operations</strong></div><div className="admin-top-actions"><button type="button" className="admin-primary-button" onClick={() => setShowQrScanner(true)}><Icon name="search" size={16} /> Scan member QR</button><span className="admin-role-tag"><Icon name="shield" size={14} /> Staff</span></div></header>
      <div className="admin-content">
        <div className="admin-page-heading"><div><p className="admin-eyebrow">STAFF WORKSPACE</p><h1>Member operations</h1><p className="admin-muted">Register members, find records, update contact details, record in-person payments and deactivate memberships.</p></div></div>
        {error && <p className="admin-alert" role="alert">{error}</p>}
        {notice && <p className="admin-verify-result admin-verify-active" role="status">{notice}</p>}
        <section className="admin-table-card">
          <div className="admin-table-heading"><div><h2>Register a member</h2><p className="admin-muted">Payment confirmation and activation remain an admin responsibility.</p></div></div>
          <form className="admin-advanced-form" onSubmit={registerMember}>
            <div className="admin-form-section">
              <div className="admin-form-section-heading"><span className="admin-form-step">01</span><div><h3>Personal information</h3><p>Enter the member's legal name and contact details.</p></div></div>
              <div className="admin-form-grid">
                <label className="admin-field"><span>Full name <b>*</b></span><input required maxLength={120} autoComplete="name" placeholder="e.g. Alex Sherpa" value={registration.fullName} onChange={e => setRegistration({...registration, fullName:e.target.value})} /></label>
                <label className="admin-field"><span>Email address <b>*</b></span><input required type="email" autoComplete="email" placeholder="name@example.com" value={registration.email} onChange={e => setRegistration({...registration, email:e.target.value})} /></label>
                <label className="admin-field"><span>Phone number <b>*</b></span><input required type="tel" autoComplete="tel" placeholder="Include country code" value={registration.phone} onChange={e => setRegistration({...registration, phone:e.target.value})} /></label>
              </div>
            </div>
            <div className="admin-form-section">
              <div className="admin-form-section-heading"><span className="admin-form-step">02</span><div><h3>Membership selection</h3><p>Choose the plan requested by the member.</p></div></div>
              <label className="admin-field"><span>Membership plan <b>*</b></span><select required value={registration.planId} onChange={e => setRegistration({...registration, planId:e.target.value})}><option value="">Select membership plan</option>{plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {money(plan.monthlyPrice, plan.currency)} / month</option>)}</select></label>
            </div>
            <div className="admin-form-footer"><p>Registration creates a pending member and a 30-minute password setup code. An administrator must confirm payment and activate the membership.</p><button className="admin-primary-button" type="submit" disabled={busy || !plans.length}>{busy ? 'Registering…' : 'Register member'} <Icon name="arrow" size={16}/></button></div>
          </form>
        </section>
        <section className="admin-table-card admin-staff-directory">
          <div className="admin-table-heading admin-directory-heading">
            <div><p className="admin-eyebrow">MEMBER RECORDS</p><h2>Member directory</h2><p className="admin-muted">Find a member by name, email address, phone number or membership ID.</p></div>
            {members.length > 0 && <span className="admin-directory-count">{members.length} result{members.length === 1 ? '' : 's'}</span>}
          </div>
          <form className="admin-staff-search" onSubmit={searchMembers}>
            <div className="admin-search-box admin-staff-search-box"><Icon name="search" size={19}/><input aria-label="Search member records" value={query} onChange={e => setQuery(e.target.value)} placeholder="Enter name, email, phone or membership ID" /></div>
            <button className="admin-primary-button" type="submit" disabled={busy || !query.trim()}><Icon name="search" size={16}/>{busy ? 'Searching…' : 'Search members'}</button>
            {query && <button className="admin-secondary-button" type="button" disabled={busy} onClick={() => { setQuery(''); setMembers([]); setSelected(null); setError(''); setNotice(''); }}>Clear</button>}
          </form>
          <p className="admin-search-hint">Tip: You can search using a partial name, email, phone number or the full membership ID.</p>
          {members.length > 0 ? <div className="admin-table-wrap"><table className="admin-table admin-staff-results"><thead><tr><th>Member</th><th>Membership ID</th><th>Membership plan</th><th>Current status</th><th className="admin-result-action-heading">Action</th></tr></thead><tbody>{members.map(m => <tr key={m._id}><td><strong>{m.fullName}</strong><span>{m.email}</span><small>{m.phone || 'Phone not provided'}</small></td><td className="admin-id-cell">{m.membershipId}</td><td>{m.plan?.name || '—'}</td><td><StatusPill value={m.status}/></td><td><button className="admin-view-button" onClick={() => openMember(m)}>View record <Icon name="arrow" size={14}/></button></td></tr>)}</tbody></table></div> : <div className="admin-directory-empty"><span className="admin-directory-search-icon"><Icon name="search" size={22}/></span><strong>{busy ? 'Searching member records…' : query.trim() ? 'No matching members found' : 'Search the member directory'}</strong><span>{busy ? 'Please wait while we look for matching records.' : query.trim() ? 'Check the spelling or try another search term.' : 'Enter a name, email, phone number or membership ID above to get started.'}</span></div>}
        </section>
        {selected && <section className="admin-table-card admin-record-editor">
          <div className="admin-table-heading admin-record-heading"><div><p className="admin-eyebrow">MEMBER RECORD</p><h2>{selected.fullName}</h2><p className="admin-muted">{selected.membershipId} · {selected.plan?.name || 'Membership'}</p></div><StatusPill value={selected.status}/></div>
          <form className="admin-advanced-form" onSubmit={saveMember}>
            <div className="admin-form-section">
              <div className="admin-form-section-heading"><span className="admin-form-step">01</span><div><h3>Contact information</h3><p>Update the member's current contact details.</p></div></div>
              <div className="admin-form-grid">
                <label className="admin-field"><span>Full name</span><input required maxLength={120} autoComplete="name" value={edit.fullName} onChange={e => setEdit({...edit,fullName:e.target.value})} /></label>
                <label className="admin-field"><span>Email address</span><input required type="email" autoComplete="email" disabled={user.role !== "admin"} value={edit.email} onChange={e => setEdit({...edit,email:e.target.value})} /></label>
                <label className="admin-field"><span>Phone number</span><input required type="tel" autoComplete="tel" value={edit.phone} onChange={e => setEdit({...edit,phone:e.target.value})} /></label>
              </div>
              <div className="admin-form-footer admin-record-save"><span>Only an administrator may change the member’s login email.</span><button className="admin-primary-button" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save contact details'}</button></div>
            </div>
          </form>
          <div className="admin-form-section admin-record-operations">
            <div className="admin-form-section-heading"><span className="admin-form-step">02</span><div><h3>Member operations</h3><p>Record an in-person payment or deactivate this membership.</p></div></div>
            <div className="admin-operation-grid">
              <div className="admin-field"><label htmlFor="staff-payment-method">Payment received</label><select id="staff-payment-method" value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}><option value="cash">Cash received</option><option value="card">Card received at restaurant</option></select><small>Payment remains pending until an administrator confirms it.</small></div>
              <button className="admin-secondary-button" type="button" disabled={busy} onClick={recordPayment}>Record payment</button>
              <button className="admin-danger-button" type="button" disabled={busy || selected.status === 'deactivated'} onClick={deactivateMember}>Deactivate membership</button>
            </div>
          </div>
          <p className="admin-footer-note">Staff cannot change plans or prices, manage staff accounts, confirm payments, activate memberships or view payment history. Deactivation retains the member record and its history.</p>
        </section>}
      </div>
    </main>
  </div>;
}

export default function Admin() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '');
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(Boolean(token));

  useEffect(() => {
    let cancelled = false;
    if (!token) { setChecking(false); return undefined; }
    apiRequest('/api/auth/me', { token })
      .then((data) => { if (!cancelled) setUser(data.user); })
      .catch(() => { if (!cancelled) { sessionStorage.removeItem(TOKEN_KEY); setToken(''); setUser(null); } })
      .finally(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
  }, [token]);

  async function login(email, password) {
    const data = await apiRequest('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    sessionStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
  }

  function logout() {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken('');
    setUser(null);
  }

  if (checking) return <div className="admin-login-shell"><p className="admin-muted">Verifying your secure session…</p></div>;
  if (!token || !user) return <Login onLogin={login} />;
  if (user.role === 'staff') return <StaffWorkspace token={token} user={user} onLogout={logout} />;
  return <Dashboard token={token} user={user} onLogout={logout} />;
}