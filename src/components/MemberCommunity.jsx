import { useEffect, useState } from 'react';
import { musicDate, musicTime, messageDate } from '../utils/communityDates';

const MEMBER_API = '/api/member-portal/community';
const links = [
  { title: 'Order food online', body: 'Order ahead for pickup through Toast.', url: 'https://order.toasttab.com/online/riptides-cocktail-and-grill-168-east-montauk-highway', primary: true },
  { title: 'Restaurant website', body: 'Menus, hours and restaurant information.', url: 'https://riptidescocktailsandgrills.com' },
];
const socials = [
  ['Facebook', 'https://www.facebook.com/riptidescocktailsandgrill'],
  ['Instagram', 'https://www.instagram.com/riptidescocktailsandgrill/'],
  ['TikTok', 'https://www.tiktok.com/@riptides54'],
];

export function MemberQuickLinks() {
  return <section className="rounded-3xl bg-white p-5 shadow-lg sm:p-8" aria-labelledby="riptides-links">
    <h2 id="riptides-links" className="text-2xl font-black">Explore RipTides</h2>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {links.map(({ title, body, url, primary }) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" className={'group flex flex-col gap-2 rounded-2xl border p-5 no-underline transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007d91] ' + (primary ? 'border-[#f4b321] bg-[#f4b321] text-[#06283d]' : 'border-[#d8e2e5] bg-[#f4f9f9] text-[#06283d]')}>
        <strong className="flex items-center justify-between gap-3 text-xl">{title}<span aria-hidden="true">↗</span></strong>
        <span className="text-base leading-relaxed">{body}</span>
      </a>)}
    </div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <a href="#riptides-music" className="rounded-xl border border-[#b8cdd3] px-4 py-3 text-base font-bold text-[#06576c] hover:bg-[#e6f7f8]">Live music schedule <span aria-hidden="true">↓</span></a>
      <a href="#riptides-contact" className="rounded-xl border border-[#b8cdd3] px-4 py-3 text-base font-bold text-[#06576c] hover:bg-[#e6f7f8]">Message management <span aria-hidden="true">↓</span></a>
    </div>
    <h3 className="mt-6 text-lg font-black">Follow us</h3>
    <div className="mt-3 flex flex-wrap gap-2">
      {socials.map(([name, url]) => <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="rounded-full border border-[#b8cdd3] px-5 py-3 text-base font-bold text-[#06576c] no-underline hover:bg-[#e6f7f8] focus-visible:outline-2 focus-visible:outline-offset-2">{name} <span aria-hidden="true">↗</span></a>)}
    </div>
  </section>;
}

const sectionClass = 'rounded-3xl bg-white p-5 shadow-lg sm:p-8';
const fieldClass = 'mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base focus:outline-2 focus:outline-[#007d91]';
const buttonClass = 'rounded-xl bg-[#06283d] px-5 py-3 text-base font-bold text-white disabled:opacity-50';
const secondaryClass = 'rounded-xl border border-[#b8cdd3] px-4 py-2.5 text-base font-bold text-[#06576c] disabled:opacity-40';

export function MemberMusic({ token, request }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    request(MEMBER_API + '/music', { token }).then((data) => { if (active) { setResult(data); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [token, request, refresh]);
  return <section className={sectionClass} aria-labelledby="riptides-music">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="riptides-music" className="text-2xl font-black">Live music &amp; entertainment</h2><button className={secondaryClass} onClick={() => setRefresh((n) => n + 1)}>Refresh</button></div>
    <p className="mt-2 text-base leading-relaxed text-slate-600">See what’s playing at RipTides over the next seven days. All times are local to New York.</p>
    {error ? <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-base text-red-800">{error}</p> : !result ? <p role="status" className="mt-4 text-base">Loading music schedule…</p> : <>
      <p className="mt-4 font-bold">{musicDate(result.from)} – {musicDate(result.through)}</p>
      {result.events.length ? <ul className="mt-3 grid gap-3">{result.events.map((entry) => <li key={entry.id} className="rounded-2xl border border-[#d5e6e8] bg-[#f4f9f9] p-4 sm:p-5">
        <p className="font-bold text-[#00758b]">{musicDate(entry.date)} · {musicTime(entry.time)}</p>
        <h3 className="mt-1 break-words text-xl font-black">{entry.title}</h3>
        {entry.description && <p className="mt-2 whitespace-pre-wrap break-words text-base text-slate-700">{entry.description}</p>}
      </li>)}</ul> : <p className="mt-3 rounded-xl bg-slate-50 p-4 text-base text-slate-600">No performances have been announced yet. Check back for updates.</p>}
    </>}
  </section>;
}

export function MemberMessages({ token, request }) {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    request(MEMBER_API + '/messages?page=' + page, { token }).then((data) => { if (active) { setResult(data); setLoadError(''); } })
      .catch((err) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, [token, request, page, refresh]);

  async function send(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await request(MEMBER_API + '/messages', { token, method: 'POST', body: JSON.stringify({ subject, message }) });
      setSubject(''); setMessage(''); setPage(1); setRefresh((n) => n + 1);
      setNotice('Your message has been sent to RipTides management. Check this dashboard for their reply.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <section className={sectionClass} aria-labelledby="riptides-contact">
    <h2 id="riptides-contact" className="text-2xl font-black">Message RipTides</h2>
    <p className="mt-2 text-base text-slate-600">Send a private message to management and return here to read their reply. Please don’t include payment card details or access codes.</p>
    <form onSubmit={send} className="mt-5">
      <label htmlFor="community-subject" className="block font-bold">Subject</label>
      <input id="community-subject" required maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} className={fieldClass} />
      <label htmlFor="community-message" className="mt-4 block font-bold">Your message</label>
      <textarea id="community-message" required rows={4} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} className={fieldClass} />
      {error && <p role="alert" className="mt-3 text-base text-red-800">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-base text-emerald-800">{notice}</p>}
      <button type="submit" disabled={busy || !subject.trim() || !message.trim()} className={'mt-4 ' + buttonClass}>{busy ? 'Sending…' : 'Send message'}</button>
    </form>
    <div className="mt-8 border-t border-slate-200 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xl font-black">Your messages</h3><button className={secondaryClass} onClick={() => setRefresh((n) => n + 1)}>Refresh replies</button></div>
      {loadError ? <p role="alert" className="mt-3 text-base text-red-800">{loadError}</p> : !result || result.page !== page ? <p role="status" className="mt-3 text-base">Loading messages…</p> : <>
        {!result.messages.length ? <p className="mt-3 text-base text-slate-600">No messages on this page.</p> : <div className="mt-4 space-y-3">{result.messages.map((entry) => <article key={entry.id} className="rounded-2xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="break-words text-lg font-black">{entry.subject}</h4><span className="text-base font-bold text-[#00758b]">{entry.reply ? 'Replied' : 'Awaiting reply'}</span></div>
          <p className="mt-1 text-base text-slate-600">{messageDate(entry.createdAt)}</p>
          <p className="mt-3 whitespace-pre-wrap break-words text-base">{entry.message}</p>
          {entry.reply && <div className="mt-4 rounded-xl bg-[#e6f7f8] p-4"><p className="font-bold">RipTides management · {messageDate(entry.reply.createdAt)}</p><p className="mt-2 whitespace-pre-wrap break-words">{entry.reply.text}</p></div>}
        </article>)}</div>}
        {(page > 1 || result.hasMore) && <div className="mt-4 flex flex-wrap items-center gap-3"><button className={secondaryClass} disabled={page === 1} onClick={() => setPage((n) => n - 1)}>Previous</button><span>Page {page}</span><button className={secondaryClass} disabled={!result.hasMore} onClick={() => setPage((n) => n + 1)}>Next</button></div>}
      </>}
    </div>
  </section>;
}
