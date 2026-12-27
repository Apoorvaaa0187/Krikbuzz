import { useEffect } from 'react';
import AuthPage from './auth/AuthPage.jsx';
import { AuthProvider, useAuth } from './auth/AuthContext.jsx';
import LiveMatchCentre from './matches/LiveMatchCentre.jsx';

function AccountDashboard() {
  const { user, logout, isReady } = useAuth();
  useEffect(() => { if (isReady && !user) window.location.replace('/login'); }, [isReady, user]);
  if (!isReady || !user) return <PageMessage>Checking your account…</PageMessage>;

  return <main id="main-content" tabIndex={-1} className="min-h-screen bg-[#07130f] px-4 py-5 text-white sm:px-8 sm:py-8">
    <a className="skip-link" href="#main-content">Skip to account details</a>
    <header className="site-header max-w-5xl">
      <a href="/" className="brand-lockup" aria-label="Krikbuzz Live home"><span className="brand-mark" aria-hidden="true">K</span><span>Krikbuzz <span className="text-lime-300">Live</span></span></a>
      <nav aria-label="Account navigation" className="site-nav">
        <a href="/" className="nav-link">Live match</a>
        <button onClick={() => { logout(); window.location.assign('/'); }} className="nav-button">Log out</button>
      </nav>
    </header>
    <section className="mx-auto mt-8 max-w-5xl rounded-3xl border border-white/10 bg-white/[0.035] p-6 sm:mt-12 sm:p-10">
      <p className="eyebrow">Fan account</p>
      <h1 className="mt-3 break-words text-3xl font-black tracking-tight sm:text-4xl">Welcome, {user.name}.</h1>
      <p className="mt-4 break-all text-sm leading-6 text-white/75 sm:text-base">You’re signed in as <span className="text-white">{user.email}</span>.</p>
      <p className="mt-2 text-sm text-white/60">Role: {user.role}</p>
      <a href="/" className="nav-cta mt-7">Back to the match centre</a>
    </section>
  </main>;
}

function PageMessage({ children }) {
  return <main className="grid min-h-screen place-items-center bg-[#07130f] px-6 text-white/70" role="status" aria-live="polite">{children}</main>;
}

function RouteView() {
  const path = window.location.pathname;
  if (path === '/login' || path === '/signup') return <AuthPage mode={path.slice(1)} />;
  if (path === '/dashboard') return <AccountDashboard />;
  return <LiveMatchCentre />;
}

export default function App() {
  return <AuthProvider><RouteView /></AuthProvider>;
}
