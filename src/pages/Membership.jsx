import { Link } from 'react-router-dom';
import MembershipSignup from '../components/MembershipSignup';

export default function Membership() {
  return (
    <div className="min-h-[70vh] bg-[#f7f4ec] px-4 py-12 text-[#06283d] sm:px-6">
      <div className="mx-auto max-w-5xl rounded-3xl bg-[#06283d] px-6 py-12 text-center text-white shadow-xl sm:px-12 sm:py-16">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-[#5ed7e5]">RipTides Cocktails &amp; Grill</p>
        <h1 className="mt-4 text-3xl font-black sm:text-5xl">RipTides Membership</h1>
        <p className="mx-auto mt-5 max-w-2xl text-sm leading-7 text-white/75 sm:text-base">Join the RipTides membership program, choose your plan, and access your membership details from the restaurant website.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <a href="#membership-registration" className="rounded-full bg-[#f4b321] px-7 py-3 text-sm font-black text-[#06283d]">Register for Membership</a>
          <Link to="/membership-portal" className="rounded-full border border-white/30 px-7 py-3 text-sm font-black text-white hover:bg-white/10">Member Sign In</Link>
        </div>
      </div>
      <div id="membership-registration" className="mx-auto mt-8 max-w-5xl rounded-3xl bg-white p-6 shadow-lg sm:p-10">
        <h2 className="text-2xl font-black">Become a Member</h2>
        <p className="mt-2 text-sm text-slate-600">Complete your registration below. Membership activation follows payment confirmation by RipTides.</p>
        <MembershipSignup openOnMount showFloatingButton={false} />
      </div>
    </div>
  );
}
