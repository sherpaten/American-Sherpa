import { useState } from 'react';

const inputStyle = 'mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-base';

export default function MemberPasswordSettings({ member, token, request, onSaved }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState('pin');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function close() {
    setOpen(false);
    setCurrent('');
    setPassword('');
    setConfirmation('');
    setError('');
  }

  async function save(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }
    if ([...password].length < 15 || new TextEncoder().encode(password).length > 72 || !password.trim()) {
      setError('Choose a password with at least 15 characters and no more than 72 bytes.');
      return;
    }
    setBusy(true);
    try {
      const data = await request('/api/member-portal/password', {
        token, method: 'POST',
        body: JSON.stringify({ ...(method === 'pin' ? { accessCode: current } : { password: current }), newPassword: password }),
      });
      onSaved(data);
      close();
      setMessage(data.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-3xl bg-white p-6 shadow-lg sm:p-8">
      <h3 className="text-xl font-black">Sign-in security</h3>
      <p className="mt-2 text-base leading-6 text-slate-600">{member.hasPassword
        ? 'Your password is set. You can sign in with either your password or PIN.'
        : 'Set a password now so you can sign in even if you forget your PIN.'}</p>
      {!open && <button type="button" onClick={() => { setOpen(true); setMethod(member.hasPassword ? 'password' : 'pin'); setMessage(''); }} className="mt-4 rounded-full bg-[#06283d] px-6 py-3 text-base font-bold text-white">{member.hasPassword ? 'Change password' : 'Set a password'}</button>}
      {open && <form onSubmit={save} className="mt-5 space-y-4">
        {member.hasPassword && <div>
          <label htmlFor="password-verify-method" className="block text-base font-bold">Verify your identity using</label>
          <select id="password-verify-method" value={method} disabled={busy} onChange={event => { setMethod(event.target.value); setCurrent(''); }} className={inputStyle}>
            <option value="password">Current password</option><option value="pin">Current PIN</option>
          </select>
        </div>}
        <div>
          <label htmlFor="password-current" className="block text-base font-bold">{method === 'pin' ? 'Current PIN' : 'Current password'}</label>
          <input id="password-current" type="password" autoComplete="current-password" inputMode={method === 'pin' ? 'numeric' : 'text'} pattern={method === 'pin' ? '[0-9]{4}|[0-9]{6}' : undefined} maxLength={method === 'pin' ? 6 : 72} required disabled={busy} value={current} onChange={e => setCurrent(method === 'pin' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value)} className={inputStyle} />
        </div>
        <div>
          <label htmlFor="password-new" className="block text-base font-bold">New password</label>
          <p className="mt-1 text-base text-slate-600" id="password-help">Use at least 15 characters, such as a unique passphrase.</p>
          <input id="password-new" type="password" autoComplete="new-password" aria-describedby="password-help" minLength={15} maxLength={72} required disabled={busy} value={password} onChange={e => setPassword(e.target.value)} className={inputStyle} />
        </div>
        <div>
          <label htmlFor="password-confirm" className="block text-base font-bold">Confirm new password</label>
          <input id="password-confirm" type="password" autoComplete="new-password" minLength={15} maxLength={72} required disabled={busy} value={confirmation} onChange={e => setConfirmation(e.target.value)} className={inputStyle} />
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button disabled={busy} className="rounded-full bg-[#f4b321] px-6 py-3 font-black text-[#06283d] disabled:opacity-60">{busy ? 'Saving…' : 'Save password'}</button>
          <button type="button" disabled={busy} onClick={close} className="rounded-full border border-slate-300 px-6 py-3 font-bold">Cancel</button>
        </div>
      </form>}
      {message && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-base text-emerald-800" role="status">{message}</p>}
    </section>
  );
}
