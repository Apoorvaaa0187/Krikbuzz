import { useState } from 'react';
import { useAuth } from './AuthContext.jsx';

export default function AuthPage({ mode }) {
  const isSignup = mode === 'signup';
  const { signup, login } = useAuth();
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    const form = new FormData(event.currentTarget);
    const credentials = { email: form.get('email'), password: form.get('password') };
    if (isSignup) credentials.name = form.get('name');
    try {
      if (isSignup) await signup(credentials);
      else await login(credentials);
      window.location.assign('/dashboard');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return <main id="main-content" tabIndex={-1} className="min-h-screen bg-[#07130f] px-4 py-5 text-white sm:px-8 sm:py-8">
    <a className="skip-link" href="#main-content">Skip to account form</a>
    <header className="site-header max-w-6xl">
      <a href="/" className="brand-lockup" aria-label="Krikbuzz Live home"><span className="brand-mark" aria-hidden="true">K</span><span>Krikbuzz <span className="text-lime-300">Live</span></span></a>
      <a href={isSignup ? '/login' : '/signup'} className="nav-link">{isSignup ? 'Already a member? Log in' : 'New here? Sign up'}</a>
    </header>
    <section className="mx-auto mt-14 grid max-w-5xl items-center gap-12 lg:mt-20 lg:grid-cols-2">
      <div className="hidden lg:block"><div className="mb-5 text-xs font-bold uppercase tracking-[0.25em] text-lime-300">Your seat by the boundary</div><p className="text-5xl font-black leading-[1.04] tracking-[-0.05em] xl:text-6xl">Cricket is better<br />when you’re <span className="text-lime-300">in.</span></p><p className="mt-6 max-w-md text-lg leading-7 text-white/70">Create your fan account and keep the game close, from first ball to final over.</p></div>
      <div className="mx-auto w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.035] p-6 shadow-2xl shadow-black/20 sm:p-9">
        <div className="mb-7"><p className="eyebrow">Krikbuzz Live account</p><h1 className="mt-3 text-3xl font-bold tracking-tight">{isSignup ? 'Join the fans.' : 'Welcome back.'}</h1><p className="mt-2 text-sm text-white/70">{isSignup ? 'One account to follow every moment.' : 'Log in and pick up where the match is.'}</p></div>
        <form className="space-y-5" onSubmit={handleSubmit} aria-busy={isSubmitting}>
          {isSignup && <label className="block text-sm font-medium text-white/75">Your name<input name="name" type="text" autoComplete="name" required maxLength={80} className="auth-input mt-2" placeholder="Asha Patel" /></label>}
          <label className="block text-sm font-medium text-white/75">Email address<input name="email" type="email" autoComplete="email" required maxLength={254} className="auth-input mt-2" placeholder="you@example.com" /></label>
          <label className="block text-sm font-medium text-white/75">Password<input name="password" type="password" autoComplete={isSignup ? 'new-password' : 'current-password'} required minLength={isSignup ? 8 : 1} maxLength={72} className="auth-input mt-2" placeholder={isSignup ? 'At least 8 characters' : 'Your password'} />{isSignup && <span className="mt-2 block text-xs text-white/60">Use at least 8 characters. Maximum 72 UTF-8 bytes.</span>}</label>
          {error && <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-sm leading-5 text-rose-100">{error}</p>}
          <button type="submit" disabled={isSubmitting} className="w-full rounded-xl bg-lime-300 px-5 py-3.5 text-sm font-bold text-[#102018] transition hover:bg-lime-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-200 disabled:cursor-wait disabled:opacity-60">{isSubmitting ? 'Please wait…' : isSignup ? 'Create fan account' : 'Log in'}</button>
        </form>
        <p className="mt-6 text-center text-xs leading-5 text-white/60">By continuing, you’re joining Krikbuzz Live as a fan.</p>
      </div>
    </section>
  </main>;
}
