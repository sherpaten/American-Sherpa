import { useEffect, useState } from 'react';
import { musicDate, musicTime, messageDate } from '../utils/communityDates';

const BASE = '/api/admin-community';
const emptyEvent = { title: '', date: '', time: '', description: '' };
const field = 'mt-2 block w-full min-w-0 rounded-xl border border-slate-300 bg-white p-3 text-base text-[#123342] focus:outline-2 focus:outline-[#007f95]';
const mainButton = 'rounded-xl bg-[#007f95] px-4 py-3 text-base font-bold text-white disabled:opacity-50';
const smallButton = 'rounded-xl border border-slate-300 bg-white px-4 py-2 text-base font-bold text-[#123342] disabled:opacity-50';
const card = 'rounded-2xl border border-slate-200 bg-white p-5 sm:p-6';

function Pagination({ page, hasMore, onPage, busy }) {
  if (page === 1 && !hasMore) return null;
  return <div className="mt-4 flex flex-wrap items-center gap-3"><button className={smallButton} disabled={busy || page === 1} onClick={() => onPage(page - 1)}>Previous</button><span className="text-base">Page {page}</span><button className={smallButton} disabled={busy || !hasMore} onClick={() => onPage(page + 1)}>Next</button></div>;
}

export function AdminMusic({ token, request }) {
  const [form, setForm] = useState(emptyEvent);
  const [selected, setSelected] = useState(null);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    request(BASE + '/music?page=' + page, { token }).then((data) => { if (active) { setResult(data); setLoadError(''); } })
      .catch((err) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, [page, refresh, request, token]);

  function change(key, value) { setForm((current) => ({ ...current, [key]: value })); }
  function reset() { setSelected(null); setForm(emptyEvent); setError(''); }
  function edit(entry) {
    setSelected(entry.id); setForm({ title: entry.title, date: entry.date, time: entry.time, description: entry.description || '' });
    setError(''); setNotice(''); document.getElementById('music-admin-form')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await request(BASE + '/music' + (selected ? '/' + selected : ''), { token, method: selected ? 'PATCH' : 'POST', body: JSON.stringify(form) });
      setNotice(selected ? 'Performance updated.' : 'Performance published.');
      reset(); setPage(1); setRefresh((n) => n + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function remove(entry) {
    if (!window.confirm('Remove ' + entry.title + ' from the music schedule?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await request(BASE + '/music/' + entry.id, { token, method: 'DELETE' });
      if (selected === entry.id) reset();
      setPage(1); setRefresh((n) => n + 1); setNotice('Performance removed.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <div className="space-y-4 text-base">
    <section className={card}>
      <h2 className="text-2xl font-black">Weekly entertainment schedule</h2>
      <p className="mt-2 leading-relaxed text-slate-600">Add upcoming performances. Members automatically see the next seven days. Enter dates and start times in New York local time.</p>
      <form id="music-admin-form" onSubmit={save} className="mt-5 grid gap-4">
        <h3 className="text-xl font-bold">{selected ? 'Edit performance' : 'Add a performance'}</h3>
        <label className="font-bold">Artist or event name<input required maxLength={120} className={field} value={form.title} onChange={(e) => change('title', e.target.value)} /></label>
        <div className="grid gap-4 sm:grid-cols-2"><label className="min-w-0 font-bold">Date<input required type="date" className={field} value={form.date} onChange={(e) => change('date', e.target.value)} /></label><label className="min-w-0 font-bold">Start time<input required type="time" className={field} value={form.time} onChange={(e) => change('time', e.target.value)} /></label></div>
        <label className="font-bold">Details (optional)<textarea rows={3} maxLength={500} className={field} value={form.description} onChange={(e) => change('description', e.target.value)} /></label>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
        {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
        <div className="flex flex-wrap gap-3"><button type="submit" className={mainButton} disabled={busy || !form.title.trim()}>{busy ? 'Saving…' : selected ? 'Save changes' : 'Publish performance'}</button>{selected && <button type="button" className={smallButton} disabled={busy} onClick={reset}>Cancel editing</button>}</div>
      </form>
    </section>
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xl font-bold">Upcoming performances</h3><button className={smallButton} disabled={busy} onClick={() => setRefresh((n) => n + 1)}>Refresh</button></div>
      {loadError ? <p role="alert" className="mt-4 text-red-800">{loadError}</p> : !result || result.page !== page ? <p role="status" className="mt-4">Loading performances…</p> : <>
        {!result.events.length ? <p className="mt-4 text-slate-600">No upcoming performances on this page.</p> : <ul className="mt-4 divide-y divide-slate-200">{result.events.map((entry) => <li key={entry.id} className="flex flex-wrap items-start justify-between gap-4 py-4">
          <div className="min-w-0 flex-1"><p className="font-bold text-[#00758b]">{musicDate(entry.date)} · {musicTime(entry.time)}</p><h4 className="mt-1 break-words text-lg font-black">{entry.title}</h4>{entry.description && <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{entry.description}</p>}</div>
          <div className="flex flex-wrap gap-2"><button className={smallButton} disabled={busy} onClick={() => edit(entry)}>Edit</button><button className="rounded-xl bg-red-50 px-4 py-2 font-bold text-red-800 disabled:opacity-50" disabled={busy} onClick={() => remove(entry)}>Remove</button></div>
        </li>)}</ul>}
        <Pagination page={page} hasMore={result.hasMore} onPage={setPage} busy={busy} />
      </>}
    </section>
  </div>;
}

export function AdminMessages({ token, request }) {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    request(BASE + '/messages?status=' + status + '&page=' + page, { token }).then((data) => { if (active) { setResult({ ...data, status }); setLoadError(''); } })
      .catch((err) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, [token, request, refresh, status, page]);
  async function send(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await request(BASE + '/messages/' + selected + '/reply', { token, method: 'POST', body: JSON.stringify({ text: reply }) });
      setSelected(null); setReply(''); setPage(1); setRefresh((n) => n + 1);
      setNotice('Reply sent. The member can read it in their dashboard.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  function chooseStatus(value) { setStatus(value); setPage(1); setSelected(null); setReply(''); setError(''); setNotice(''); }
  return <section className={card + ' text-base'}>
    <h2 className="text-2xl font-black">Member inbox</h2>
    <p className="mt-2 leading-relaxed text-slate-600">Read messages from the membership portal and send a private reply. Members can view their own replies when they sign in.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      {[['pending', 'Awaiting reply'], ['all', 'All messages']].map(([value, label]) => <button key={value} aria-pressed={status === value} className={status === value ? mainButton : smallButton} disabled={busy} onClick={() => chooseStatus(value)}>{label}</button>)}
      <button className={smallButton} disabled={busy} onClick={() => setRefresh((n) => n + 1)}>Refresh</button>
    </div>
    {notice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
    {loadError ? <p role="alert" className="mt-4 text-red-800">{loadError}</p> : !result || result.status !== status || result.page !== page ? <p role="status" className="mt-4">Loading inbox…</p> : <>
      {!result.messages.length ? <p className="mt-5 rounded-xl bg-slate-50 p-4 text-slate-600">No messages on this page.</p> : <div className="mt-4 space-y-4">{result.messages.map((entry) => <article key={entry.id} className="rounded-xl border border-slate-200 p-4">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="break-words text-xl font-bold">{entry.subject}</h3><span className="font-bold text-[#00758b]">{entry.reply ? 'Replied' : 'Awaiting reply'}</span></div>
        <p className="mt-2 break-words font-semibold">{entry.memberName} · {entry.membershipId}</p><p className="break-words text-slate-600">{entry.email} · {messageDate(entry.createdAt)}</p>
        <p className="mt-4 whitespace-pre-wrap break-words">{entry.message}</p>
        {entry.reply ? <div className="mt-4 rounded-xl bg-[#e6f7f8] p-4"><p className="font-bold">Management reply · {messageDate(entry.reply.createdAt)}</p><p className="mt-2 whitespace-pre-wrap break-words">{entry.reply.text}</p></div> : selected === entry.id ? <form onSubmit={send} className="mt-4">
          <label className="block font-bold">Your reply<textarea className={field} required maxLength={2000} rows={4} value={reply} onChange={(e) => setReply(e.target.value)} /></label>
          <div className="mt-3 flex flex-wrap gap-2"><button type="submit" className={mainButton} disabled={busy || !reply.trim()}>{busy ? 'Sending…' : 'Send reply'}</button><button type="button" className={smallButton} disabled={busy} onClick={() => { setSelected(null); setReply(''); }}>Cancel</button></div>
        </form> : <button className={smallButton + ' mt-4'} disabled={busy} onClick={() => { setSelected(entry.id); setReply(''); setError(''); setNotice(''); }}>Reply</button>}
      </article>)}</div>}
      <Pagination page={page} hasMore={result.hasMore} onPage={(next) => { setPage(next); setSelected(null); setReply(''); }} busy={busy} />
    </>}
  </section>;
}
