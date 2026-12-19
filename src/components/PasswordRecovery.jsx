import { useState } from 'react';

const field = 'mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:outline-2 focus:outline-[#007d91]';
const primary = 'mt-5 w-full rounded-full bg-[#f4b321] px-6 py-3 text-base font-black text-[#06283d] disabled:opacity-60';
const link = 'rounded-lg py-2 text-base font-bold text-[#006b80] underline focus-visible:outline-2 focus-visible:outline-offset-2';

export default function PasswordRecovery({ request, initialEmail, initialMode, onBack, onComplete }) {
  const [email, setEmail] = useState(initialEmail || '');
  const [step, setStep] = useState(initialMode === 'setup' ? 'setup' : 'request');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function switchMode(next) {
    setStep(next); setCode(''); setNewPassword(''); setConfirmation(''); setError(''); setNotice('');
  }

  async function sendCode(event) {
    event?.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const data = await request('/api/member-portal/recover-password/request', {
        method: 'POST', body: JSON.stringify({ email: normalizedEmail }),
      });
      setEmail(normalizedEmail); setStep('reset'); setCode(''); setNotice(data.message);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function savePassword(event) {
    event.preventDefault(); setError(''); setNotice('');
    if (newPassword !== confirmation) { setError('Your passwords do not match.'); return; }
    if ([...newPassword].length < 15 || new TextEncoder().encode(newPassword).length > 72 || !newPassword.trim()) {
      setError('Use a password of at least 15 characters and no more than 72 bytes.'); return;
    }
    setBusy(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const data = await request(step === 'setup' ? '/api/member-portal/setup-password' : '/api/member-portal/recover-password/reset', {
        method: 'POST', body: JSON.stringify({ email: normalizedEmail, code, newPassword }),
      });
      onComplete(normalizedEmail, data.message);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const setup = step === 'setup';
  return <>
    <button type="button" disabled={busy} onClick={onBack} className={link}>← Back to member sign in</button>
    <h2 className="mt-3 text-2xl font-black">{setup ? 'Set up or reset your password' : step === 'request' ? 'Forgot your password?' : 'Reset your password'}</h2>
    {step === 'request' ? <>
      <p className="mt-2 text-base leading-relaxed text-slate-600">Enter your registered email address to request a one-time verification code.</p>
      <form onSubmit={sendCode} className="mt-5">
        <label className="block text-base font-bold" htmlFor="recovery-email">Registered email address</label>
        <input id="recovery-email" type="email" required maxLength={254} autoComplete="email" disabled={busy} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" className={field} />
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-base text-red-800">{error}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? 'Requesting code…' : 'Send verification code'}</button>
      </form>
    </> : <>
      <p className="mt-2 break-words text-base leading-relaxed text-slate-600">{setup
        ? 'If you registered before passwords were available, use your original membership PIN. If you received a new setup code from RipTides, use that code instead. New setup codes expire in 30 minutes.'
        : <>If an account matches <strong>{email}</strong>, check your inbox and spam folder. The verification code expires in 10 minutes.</>}</p>
      {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-4 text-base text-emerald-800">{notice}</p>}
      {!setup && <button type="button" disabled={busy} className={link + ' mt-2'} onClick={() => switchMode('request')}>Use a different email</button>}
      <form onSubmit={savePassword} className="mt-5">
        {setup && <>
          <label className="block text-base font-bold" htmlFor="setup-email">Registered email address</label>
          <input id="setup-email" type="email" required maxLength={254} autoComplete="email" disabled={busy} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" className={field} />
        </>}
        <label className="mt-4 block text-base font-bold" htmlFor="recovery-code">{setup ? 'Setup code or original PIN' : 'Email verification code'}</label>
        <input id="recovery-code" required disabled={busy} type="text" inputMode="numeric" pattern={setup ? '(?:[0-9]{4}|[0-9]{6})' : '[0-9]{6}'} minLength={setup ? 4 : 6} maxLength={6} autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder={setup ? 'Your setup code' : '6-digit code'} className={field + ' tracking-widest'} />
        <label className="mt-5 block text-base font-bold" htmlFor="recovery-new-password">New password</label>
        <p className="mt-1 text-base text-slate-600">Choose a unique passphrase of at least 15 characters.</p>
        <input id="recovery-new-password" required disabled={busy} type="password" minLength={15} maxLength={72} autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} className={field} />
        <label className="mt-5 block text-base font-bold" htmlFor="recovery-confirm-password">Confirm password</label>
        <input id="recovery-confirm-password" required disabled={busy} type="password" minLength={15} maxLength={72} autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} className={field} />
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-base text-red-800">{error}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : 'Save my password'}</button>
      </form>
      {!setup && <div className="mt-4">
        <button type="button" disabled={busy} onClick={sendCode} className={link}>Resend verification code</button>
        <p className="text-base text-slate-600">Wait at least one minute before requesting another.</p>
      </div>}
    </>}
    <div className="mt-6 border-t border-slate-200 pt-4 text-base leading-relaxed text-slate-600">
      {setup ? <button type="button" disabled={busy} onClick={() => switchMode('request')} className={link}>Request a code by email</button>
        : <button type="button" disabled={busy} onClick={() => switchMode('setup')} className={link}>Already have a setup code or original PIN?</button>}
      <p>Can't access your email or code? <a className="font-bold text-[#006b80] underline" href="mailto:riptides@americansherpatours.com">Contact RipTides management</a> for a verified, one-time setup code. You do not need to register again.</p>
    </div>
  </>;
}
