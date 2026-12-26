import { useEffect } from 'react';
import AuthPage from './auth/AuthPage.jsx';
import { AuthProvider, useAuth } from './auth/AuthContext.jsx';
import LiveMatchCentre from './matches/LiveMatchCentre.jsx';

function AccountDashboard() {
  const { user, logout, isReady } = useAuth();
  useEffect(() => { if (isReady && !user) window.location.replace('/login'); }, [isReady, user]);
  if (!isReady || !user) return <PageMessage>Checking your account…</PageMessage>;
  return <main className="min-h-screen bg-[#07130f] px-6 py-8 text-white sm:px-10"><header className="mx-auto flex max-w-5xl items-center justify-between"><a href="/" className="font-bold">krikbuzz<span className="text-lime-300"> live</span></a><div className="flex items-center gap-3"><a href="/" className="rounded-lg px-3 py-2 text-sm text-white/65 hover:text-lime-200">Live match</a><button onClick={() => { logout(); window.location.assign('/'); }} className="rounded-lg border border-white/10 px-4 py-2 text-sm text-white/65 hover:text-white">Log out</button></div></header><section className="mx-auto mt-16 max-w-5xl rounded-3xl border border-white/10 bg-white/[0.035] p-7 sm:p-10"><p className="text-xs font-bold uppercase tracking-[0.2em] text-lime-300">Fan account</p><h1 className="mt-3 text-4xl font-black tracking-tight">Welcome, {user.name}.</h1><p className="mt-4 text-white/55">You’re signed in as <span className="text-white">{user.email}</span>.</p><p className="mt-2 text-sm text-white/40">Role: {user.role}</p><a href="/" className="mt-8 inline-block rounded-xl bg-lime-300 px-5 py-3 text-sm font-bold text-[#102018] hover:bg-lime-200">Back to the match centre</a></section></main>;
}

function PageMessage({ children }) { return <main className="grid min-h-screen place-items-center bg-[#07130f] px-6 text-white/60">{children}</main>; }

function RouteView() {
  const path = window.location.pathname;
  if (path === '/login' || path === '/signup') return <AuthPage mode={path.slice(1)} />;
  if (path === '/dashboard') return <AccountDashboard />;
  return <LiveMatchCentre />;
}

export default function App() { return <AuthProvider><RouteView /></AuthProvider>; }
