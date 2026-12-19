import { useState } from 'react';

const field = 'mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:outline-2 focus:outline-[#007d91]';
const primary = 'mt-5 w-full rounded-full bg-[#f4b321] px-6 py-3 text-base font-black text-[#06283d] disabled:opacity-60';
const link = 'rounded-lg py-2 text-base font-bold text-[#006b80] underline focus-visible:outline-2 focus-visible:outline-offset-2';
const digits = (value) => value.replace(/\D/g, '').slice(0, 6);

export default function PinRecovery({ request, initialEmail, onBack, onComplete }) {
  const [email, setEmail] = useState(initialEmail || '');
  const [step, setStep] = useState('request');
  const [code, setCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function sendCode(event) {
    event?.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const data = await request('/api/member-portal/recover-pin/request', {
        method: 'POST', body: JSON.stringify({ email: normalizedEmail }),
      });
      setEmail(normalizedEmail); setStep('reset'); setCode(''); setNotice(data.message);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function reset(event) {
    event.preventDefault(); setError(''); setNotice('');
    if (newPin !== confirmPin) { setError('Your new PINs do not match. Please try again.'); return; }
    setBusy(true);
    try {
      const data = await request('/api/member-portal/recover-pin/reset', {
        method: 'POST', body: JSON.stringify({ email, code, newPin }),
      });
      onComplete(email, data.message);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  function changeEmail() {
    setStep('request'); setCode(''); setNewPin(''); setConfirmPin(''); setError(''); setNotice('');
  }

  return <>
    <button type="button" disabled={busy} onClick={onBack} className={link}>← Back to member sign in</button>
    <h2 className="mt-3 text-2xl font-black">{step === 'request' ? 'Forgot your PIN?' : 'Set a new PIN'}</h2>
    {step === 'request' ? <>
      <p className="mt-2 text-base leading-relaxed text-slate-600">Enter the email address registered with your membership. We’ll send a one-time verification code so you can reset your PIN securely.</p>
      <form onSubmit={sendCode} className="mt-5">
        <label className="block text-base font-bold" htmlFor="recovery-email">Registered email address</label>
        <input id="recovery-email" type="email" required maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className={field} />
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-base text-red-800">{error}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? 'Requesting code…' : 'Send verification code'}</button>
      </form>
    </> : <>
      <p className="mt-2 break-words text-base leading-relaxed text-slate-600">Check your inbox and spam folder for a six-digit verification code sent to <strong>{email}</strong>. The code expires after 10 minutes.</p>
      {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-4 text-base text-emerald-800">{notice}</p>}
      <button type="button" disabled={busy} className={link + ' mt-2'} onClick={changeEmail}>Use a different email</button>
      <form onSubmit={reset} className="mt-3">
        <label className="block text-base font-bold" htmlFor="recovery-code">Email verification code</label>
        <input id="recovery-code" required type="text" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} autoComplete="one-time-code" value={code} onChange={(event) => setCode(digits(event.target.value))} placeholder="6-digit code" className={field + ' tracking-widest'} />
        <label className="mt-5 block text-base font-bold" htmlFor="recovery-new-pin">New six-digit PIN</label>
        <input id="recovery-new-pin" required type="password" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} autoComplete="new-password" value={newPin} onChange={(event) => setNewPin(digits(event.target.value))} className={field + ' tracking-widest'} />
        <p className="mt-2 text-base text-slate-600">Choose a PIN you can remember. Avoid repeated digits and easy sequences.</p>
        <label className="mt-5 block text-base font-bold" htmlFor="recovery-confirm-pin">Confirm new PIN</label>
        <input id="recovery-confirm-pin" required type="password" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} autoComplete="new-password" value={confirmPin} onChange={(event) => setConfirmPin(digits(event.target.value))} className={field + ' tracking-widest'} />
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-base text-red-800">{error}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? 'Resetting PIN…' : 'Reset my PIN'}</button>
      </form>
      <div className="mt-4">
        <button type="button" disabled={busy} onClick={sendCode} className={link}>Resend verification code</button>
        <p className="text-base text-slate-600">Wait at least one minute before requesting another code.</p>
      </div>
    </>}
    <div className="mt-6 border-t border-slate-200 pt-4 text-base leading-relaxed text-slate-600">
      Cannot receive the email? <a className="font-bold text-[#006b80] underline" href="mailto:riptides@americansherpatours.com">Contact RipTides management</a> for a verified manual PIN reset. You do not need to register again.
    </div>
  </>;
}
