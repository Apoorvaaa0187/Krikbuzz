function App() {
  return (
    <main className="min-h-screen overflow-hidden bg-[#07130f] text-white">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6 sm:px-10">
        <a className="flex items-center gap-3" href="/" aria-label="Krikbuzz Live home">
          <span className="grid size-10 place-items-center rounded-xl bg-lime-300 text-lg font-black text-[#102018]">K</span>
          <span className="text-lg font-bold tracking-tight">krikbuzz<span className="text-lime-300"> live</span></span>
        </a>
        <span className="rounded-full border border-white/10 px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-white/60">Cricket, in the moment</span>
      </header>

      <section className="mx-auto grid min-h-[78vh] w-full max-w-6xl items-center gap-14 px-6 pb-16 pt-10 sm:px-10 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="relative z-10">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-lime-300/20 bg-lime-300/5 px-3 py-2 text-sm text-lime-200">
            <span className="size-2 animate-pulse rounded-full bg-lime-300" /> Every ball brings a new story
          </div>
          <h1 className="max-w-2xl text-5xl font-black leading-[1.04] tracking-[-0.055em] sm:text-7xl">
            Feel every<br /><span className="text-lime-300">moment.</span> Follow<br />every match.
          </h1>
          <p className="mt-7 max-w-lg text-base leading-7 text-white/60 sm:text-lg">
            Your match centre for the live score, the turning points, and the details that make cricket unforgettable.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <a href="#about" className="rounded-xl bg-lime-300 px-6 py-3.5 text-sm font-bold text-[#102018] transition hover:bg-lime-200">Explore Krikbuzz Live <span aria-hidden="true">↗</span></a>
            <span className="text-sm text-white/40">Made for the love of the game</span>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-md" aria-label="Decorative cricket field illustration">
          <div className="absolute -inset-8 rounded-full bg-lime-300/10 blur-3xl" />
          <div className="relative aspect-square overflow-hidden rounded-[2rem] border border-white/10 bg-[#0b2017] p-6 shadow-2xl shadow-black/30">
            <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'radial-gradient(#b7f36b 1px, transparent 1px)', backgroundSize: '22px 22px' }} />
            <div className="relative grid h-full place-items-center">
              <div className="absolute size-[82%] rounded-full border border-lime-200/20" />
              <div className="absolute size-[64%] rounded-full border border-lime-200/25" />
              <div className="absolute size-[43%] rounded-full border border-lime-200/30 bg-lime-300/[0.04]" />
              <div className="relative flex h-[48%] w-[17%] items-center justify-center rounded-full border border-amber-100/30 bg-amber-100/10">
                <div className="h-[78%] w-[18%] rounded-full bg-[#c9a879] shadow-[0_0_35px_#c9a87955]" />
                <span className="absolute top-[12%] h-4 w-1 rounded-full bg-white/70" />
                <span className="absolute top-[12%] h-4 w-1 translate-x-2 rounded-full bg-white/70" />
                <span className="absolute top-[12%] h-4 w-1 -translate-x-2 rounded-full bg-white/70" />
              </div>
              <div className="absolute right-[18%] top-[27%] size-3 rounded-full bg-lime-300 shadow-[0_0_22px_8px_#b7f36b55]" />
              <div className="absolute bottom-7 left-7 rounded-xl border border-white/10 bg-[#07130f]/80 px-4 py-3 backdrop-blur">
                <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">The game lives here</div>
                <div className="mt-1 text-sm font-semibold">Stay close to every ball.</div>
              </div>
              <span className="absolute right-7 top-7 text-xs font-bold uppercase tracking-[0.2em] text-white/35">01 · 06 · 26</span>
            </div>
          </div>
        </div>
      </section>

      <footer id="about" className="mx-auto flex w-full max-w-6xl flex-col gap-3 border-t border-white/10 px-6 py-6 text-xs text-white/35 sm:flex-row sm:items-center sm:justify-between sm:px-10">
        <span>© 2026 Krikbuzz Live</span>
        <span>Live cricket. Clearer than ever.</span>
      </footer>
    </main>
  );
}

export default App;
