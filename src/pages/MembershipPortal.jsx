import { useEffect, useRef, useState } from 'react';
import { MemberQuickLinks, MemberMusic, MemberMessages } from '../components/MemberCommunity';
import PasswordRecovery from '../components/PasswordRecovery';
import MemberPasswordSettings from '../components/MemberPasswordSettings';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
const TOKEN_KEY = 'riptides_member_token';

async function request(path, { token, ...options } = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.message || 'Request failed.');
  return data;
}

function MemberQrCode({ value, memberId, memberName, planName }) {
  const containerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!value || !containerRef.current) return undefined;
    let cancelled = false;
    const renderCode = () => {
      if (cancelled || !containerRef.current || !window.QRCode) return false;
      containerRef.current.innerHTML = '';
      new window.QRCode(containerRef.current, {
        text: value,
        width: 240,
        height: 240,
        colorDark: '#06283d',
        colorLight: '#ffffff',
        correctLevel: window.QRCode.CorrectLevel?.M || 0,
      });
      setReady(true);
      return true;
    };
    if (renderCode()) return () => { cancelled = true; };
    let script = document.querySelector('script[data-riptides-qr-library]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js';
      script.async = true;
      script.dataset.riptidesQrLibrary = 'true';
      document.head.appendChild(script);
    }
    const onLoad = () => { if (!renderCode()) setError('QR code could not be displayed. Please refresh and try again.'); };
    const onError = () => setError('QR code library could not load. Check your internet connection and refresh.');
    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);
    return () => {
      cancelled = true;
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };
  }, [value]);

  function downloadQrCode() {
    if (!containerRef.current || !ready) return;
    const qrCanvas = containerRef.current.querySelector('canvas');
    const qrImage = containerRef.current.querySelector('img');
    if (!qrCanvas && !qrImage) {
      setError('Your QR image is not ready to download. Please refresh and try again.');
      return;
    }

    const card = document.createElement('canvas');
    card.width = 1200;
    card.height = 1500;
    const context = card.getContext('2d');
    if (!context) {
      setError('Your membership card could not be created. Please try again.');
      return;
    }

    // Create a gallery-ready membership card with the restaurant name,
    // member details and the same secure QR code used by staff verification.
    context.fillStyle = '#f7f4ec';
    context.fillRect(0, 0, card.width, card.height);
    context.fillStyle = '#06283d';
    context.fillRect(0, 0, card.width, 430);
    context.fillStyle = '#5ed7e5';
    context.fillRect(0, 420, card.width, 10);
    context.textAlign = 'center';
    context.fillStyle = '#5ed7e5';
    context.font = 'bold 30px Arial, sans-serif';
    context.fillText('RIPTIDES COCKTAILS & GRILL', 600, 105);
    context.fillStyle = '#ffffff';
    context.font = 'bold 64px Arial, sans-serif';
    context.fillText('MEMBERSHIP CARD', 600, 205);
    context.fillStyle = '#d9e6eb';
    context.font = '30px Arial, sans-serif';
    context.fillText('Your digital member identification', 600, 275);

    context.fillStyle = '#06283d';
    context.font = 'bold 48px Arial, sans-serif';
    context.fillText(String(memberName || 'RipTides Member').slice(0, 30), 600, 535);
    context.fillStyle = '#007d91';
    context.font = 'bold 30px Arial, sans-serif';
    context.fillText(String(planName || 'Membership').slice(0, 42), 600, 600);
    context.fillStyle = '#52616b';
    context.font = '26px Arial, sans-serif';
    context.fillText('MEMBERSHIP REFERENCE', 600, 690);
    context.fillStyle = '#06283d';
    context.font = 'bold 38px Arial, sans-serif';
    context.fillText(String(memberId || '').slice(0, 32), 600, 745);

    const qrSize = 430;
    const qrX = (card.width - qrSize) / 2;
    const qrY = 815;
    context.fillStyle = '#ffffff';
    context.fillRect(qrX - 28, qrY - 28, qrSize + 56, qrSize + 56);
    if (qrCanvas) {
      context.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
    } else {
      const drawImage = () => {
        context.drawImage(qrImage, qrX, qrY, qrSize, qrSize);
        finishCard();
      };
      if (qrImage.complete && qrImage.naturalWidth) drawImage();
      else {
        qrImage.onload = drawImage;
        qrImage.onerror = () => setError('Your QR image could not be loaded. Please refresh and try again.');
        return;
      }
      return;
    }
    finishCard();

    function finishCard() {
      context.fillStyle = '#52616b';
      context.font = '25px Arial, sans-serif';
      context.textAlign = 'center';
      context.fillText('Present this QR code to RipTides staff', 600, 1375);
      context.font = '21px Arial, sans-serif';
      context.fillText('Membership status is checked live when scanned', 600, 1420);
      const link = document.createElement('a');
      link.href = card.toDataURL('image/png');
      link.download = `riptides-membership-card-${memberId || 'member'}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
  }

  return (
    <section className="mt-6 rounded-3xl border border-[#5ed7e5]/30 bg-[#06283d] p-4 sm:p-6 text-center text-white">
      <p className="text-base font-black uppercase tracking-[0.18em] text-[#5ed7e5]">Your digital membership card</p>
      <h3 className="mt-2 text-xl font-black">Show this QR code to RipTides staff</h3>
      <p className="mt-2 text-base text-white/70">Staff can scan it to check your current membership status.</p>
      <div className="mx-auto mt-5 flex min-h-[240px] w-full max-w-[272px] items-center justify-center rounded-2xl bg-white p-3">
        <div ref={containerRef} className="min-w-0 max-w-full [&_canvas]:h-auto [&_img]:h-auto" aria-label="Your secure membership QR code" />
        {!ready && !error && <span className="text-base text-slate-500">Preparing your QR code…</span>}
        {error && <span className="max-w-[220px] text-base text-red-700">{error}</span>}
      </div>
      <button type="button" onClick={downloadQrCode} disabled={!ready || Boolean(error)} className="mt-5 w-full rounded-full bg-[#f4b321] px-6 py-3 font-black text-[#06283d] disabled:cursor-not-allowed disabled:opacity-50">Download membership card</button>
      <p className="mt-3 text-base text-white/60">Save this branded membership card to your phone gallery and show it to staff. Your membership status is checked live whenever it is scanned.</p>
    </section>
  );
}

function date(value) {
  if (!value) return 'Not set';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Not set' : parsed.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}
function money(amount, currency = 'USD') {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(Number(amount || 0));
}

// The badge is presentation only; staff still verify eligibility against the
// live membership database using the QR scanner or member lookup.
function MembershipStatusBadge({ member }) {
  const status = String(member.subscription?.status || member.status || 'unknown').toLowerCase();
  const tone = status === 'active'
    ? 'bg-emerald-700 text-white'
    : ['pending_payment', 'pending_confirmation', 'pending', 'cancellation_scheduled'].includes(status)
      ? 'bg-amber-100 text-amber-900'
      : ['expired', 'cancelled', 'deactivated', 'suspended'].includes(status)
        ? 'bg-red-100 text-red-800'
        : 'bg-slate-100 text-slate-700';

  return (
    <span role="status" className={`inline-flex max-w-full items-center justify-center rounded-full px-5 py-3 text-center text-xl leading-tight font-black uppercase tracking-wide sm:px-6 sm:text-2xl ${tone}`}>
      {status.replaceAll('_', ' ')}
    </span>
  );
}

export default function MembershipPortal() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '');
  const [member, setMember] = useState(null);
  const [email, setEmail] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadMember(currentToken = token) {
    const data = await request('/api/member-portal/me', { token: currentToken });
    setMember(data.member);
  }

  useEffect(() => {
    if (!token) return;
    let active = true;
    request('/api/member-portal/me', { token }).then((data) => {
      if (active) setMember(data.member);
    }).catch(() => {
      if (active) { sessionStorage.removeItem(TOKEN_KEY); setToken(''); setMember(null); }
    });
    return () => { active = false; };
  }, [token]);

  async function signIn(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await request('/api/member-portal/access', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      sessionStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token); setMember(data.member); setPassword(''); setShowPassword(false);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function cancelMembership() {
    if (!window.confirm('Request cancellation? Your membership benefits remain active until the effective date. No automatic refund is issued.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const data = await request('/api/member-portal/cancel', {
        token, method: 'POST', body: JSON.stringify({ reason }),
      });
      setNotice(data.message);
      await loadMember();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  function signOut() {
    sessionStorage.removeItem(TOKEN_KEY); setToken(''); setMember(null); setNotice('You have signed out.');
  }

  return (
    <div className="min-h-[75vh] bg-[#f7f4ec] px-4 py-12 text-[#06283d] sm:px-6">
      <div className={'mx-auto ' + (member ? 'max-w-5xl' : 'max-w-2xl')}>
        <div className="rounded-3xl bg-[#06283d] p-7 text-white shadow-xl sm:p-10">
          <p className="text-base font-black uppercase tracking-[0.2em] text-[#5ed7e5]">RipTides Cocktails &amp; Grill</p>
          <h1 className="mt-3 text-3xl font-black sm:text-4xl">Membership Portal</h1>
          <p className="mt-3 max-w-xl text-base leading-6 text-white/75">Manage your membership, order food, see upcoming entertainment and contact the RipTides team.</p>
        </div>
        {!member ? (
          <div className="mt-6 rounded-3xl bg-white p-6 shadow-lg sm:p-8">
            {recoveryMode ? <PasswordRecovery request={request} initialEmail={email} initialMode={recoveryMode} onBack={() => setRecoveryMode(null)} onComplete={(registeredEmail, message) => { setEmail(registeredEmail); setPassword(''); setRecoveryMode(null); setError(''); setNotice(message); }} /> : <>
            <h2 className="text-xl font-black">Member sign in</h2>
            <p className="mt-2 text-base text-slate-600">Sign in with your registered email and password.</p>
            <form onSubmit={signIn}>
              <label className="mt-6 block text-base font-bold" htmlFor="member-email">Email address</label>
              <input id="member-email" type="email" required autoComplete="username" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3" />
              <label className="mt-4 block text-base font-bold" htmlFor="member-password">Password</label>
              <div className="relative mt-2">
                <input id="member-password" required type={showPassword ? 'text' : 'password'} autoComplete="current-password" maxLength={72} value={password} onChange={e => setPassword(e.target.value)} placeholder="Your password" className="w-full rounded-xl border border-slate-300 px-4 py-3 pr-20" />
                <button type="button" aria-pressed={showPassword} onClick={() => setShowPassword(current => !current)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded px-2 py-2 text-base font-bold text-[#006b80]">{showPassword ? 'Hide' : 'Show'}</button>
              </div>
              {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-base text-red-700" role="alert">{error}</p>}
              {notice && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-base text-emerald-800" role="status">{notice}</p>}
              <button disabled={busy} className="mt-6 w-full rounded-full bg-[#f4b321] px-6 py-3 font-black text-[#06283d] disabled:opacity-60">{busy ? 'Signing in…' : 'Sign in'}</button>
            </form>
            <div className="mt-4 text-center">
              <button type="button" disabled={busy} onClick={() => { setRecoveryMode('email'); setPassword(''); setShowPassword(false); setError(''); setNotice(''); }} className="rounded-lg py-2 text-base font-bold text-[#006b80] underline focus-visible:outline-2 focus-visible:outline-offset-2">Forgot your password?</button>
            </div>
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-base font-bold">Existing member without a password?</p>
              <p className="mt-1 text-base leading-relaxed text-slate-600">Use your original PIN or a temporary code issued by RipTides to create your password once.</p>
              <button type="button" disabled={busy} onClick={() => { setRecoveryMode('setup'); setPassword(''); setShowPassword(false); setError(''); setNotice(''); }} className="mt-2 rounded-lg py-2 text-base font-bold text-[#006b80] underline">Set up / reset with a code</button>
            </div>
            <p className="mt-5 text-center text-base text-slate-600">Not a member yet? <a className="font-bold text-[#006b80] underline" href="/membership">Join RipTides</a></p>
            </>}
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            <MemberQuickLinks />
            <section className="rounded-3xl bg-white p-6 shadow-lg sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div><p className="text-base font-black uppercase tracking-widest text-[#008fa8]">Member record</p><h2 className="mt-2 text-2xl font-black">{member.fullName}</h2><p className="mt-1 text-base text-slate-500">{member.membershipId}</p></div>
                <MembershipStatusBadge member={member} />
              </div>
              <div className="mt-7 grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl bg-slate-50 p-4"><span className="text-base text-slate-500">Membership plan</span><strong className="mt-1 block">{member.plan?.name || '—'}</strong></div>
                <div className="rounded-2xl bg-slate-50 p-4"><span className="text-base text-slate-500">Monthly price</span><strong className="mt-1 block">{money(member.plan?.monthlyPrice, member.plan?.currency)}</strong></div>
                <div className="rounded-2xl bg-slate-50 p-4"><span className="text-base text-slate-500">Payment status</span><strong className="mt-1 block capitalize">{String(member.paymentStatus || 'pending').replaceAll('_', ' ')}</strong></div>
                <div className="rounded-2xl bg-slate-50 p-4"><span className="text-base text-slate-500">Current period ends</span><strong className="mt-1 block">{date(member.subscription?.currentPeriodEnd)}</strong></div>
              </div>
              {member.subscription?.status === 'cancellation_scheduled' && <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-base leading-6 text-amber-900">Cancellation scheduled for <strong>{date(member.subscription?.cancellationEffectiveAt)}</strong>. Your membership benefits remain available until that date. Future payment reminders are suppressed.</div>}
              {member.subscription?.status === 'active' && <div className="mt-6 border-t border-slate-100 pt-6">
                <h3 className="font-black">Cancel membership</h3>
                <p className="mt-2 text-base leading-6 text-slate-600">You can request cancellation at any time. At least one month's notice is required. Your benefits remain active until the effective date. No automatic refund is issued.</p>
                <label className="mt-4 block text-base font-bold" htmlFor="cancel-reason">Reason (optional)</label>
                <textarea id="cancel-reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Tell us why you are cancelling (optional)" className="mt-2 w-full rounded-xl border border-slate-300 p-3" />
                <button onClick={cancelMembership} disabled={busy} className="mt-4 rounded-full bg-red-700 px-6 py-3 text-base font-black text-white disabled:opacity-60">{busy ? 'Submitting…' : 'Request cancellation'}</button>
              </div>}
              {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-base text-red-700" role="alert">{error}</p>}
              {notice && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-base text-emerald-800" role="status">{notice}</p>}
              <button onClick={signOut} className="mt-6 text-base font-bold text-slate-500 underline">Sign out</button>
            </section>
            <MemberPasswordSettings token={token} request={request} onSaved={data => { sessionStorage.setItem(TOKEN_KEY, data.token); setToken(data.token); setMember(data.member); }} />
            <MemberQrCode value={member.qrToken} memberId={member.membershipId} memberName={member.fullName} planName={member.plan?.name} />
            <section className="rounded-3xl bg-white p-6 shadow-lg sm:p-8">
              <h3 className="text-xl font-black">Payment history</h3>
              {member.payments?.length ? <div className="mt-4 divide-y divide-slate-100">{member.payments.map((payment, index) => <div key={index} className="flex flex-wrap justify-between gap-2 py-3 text-base"><div><strong>{money(payment.amount, payment.currency)}</strong><p className="mt-1 text-base text-slate-500">{payment.method} · {payment.purpose} · {date(payment.recordedAt)}</p></div><span className="font-bold capitalize">{String(payment.status).replaceAll('_', ' ')}</span></div>)}</div> : <p className="mt-3 text-base text-slate-500">No payments recorded yet.</p>}
          </section>
            <MemberMusic token={token} request={request} />
            <MemberMessages token={token} request={request} />
          </div>
        )}
      </div>
    </div>
  );
}
