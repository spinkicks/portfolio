"use client";

import V0SynthMoon from "./V0SynthMoon";
import V0TypingTest from "./V0TypingTest";

const V0_SCOPED_CSS = `
.v0-root {
  --bg-main: #050511;
  --bg-card: rgba(12, 12, 20, 0.72);
  --color-cyan: #9ab8d6;
  --color-magenta: #9b88c6;
  --color-pink: #c8a2b8;
  --text-main: #d5dae4;
  --text-muted: #929aad;
  --background: var(--bg-main);
  --foreground: var(--text-main);
  background-color: var(--bg-main);
  color: var(--text-main);
  font-family: Arial, Helvetica, sans-serif;
}

.v0-root * {
  cursor: url('/cursor-main.cur'), auto;
}

.v0-root a,
.v0-root button {
  cursor: url('/cursor-hover.cur'), pointer;
}

.v0-root .glass-card {
  background: var(--bg-card);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(154, 184, 214, 0.14);
  box-shadow: 0 0 18px rgba(154, 184, 214, 0.14);
}

.v0-root .glow-cyan {
  text-shadow: 0 0 8px rgba(154, 184, 214, 0.32);
}

.v0-root .btn-glow:hover {
  box-shadow: 0 0 12px rgba(155, 136, 198, 0.28);
}

.v0-root .bg-radial-accent {
  background: radial-gradient(circle, rgba(155, 136, 198, 0.18) 0%, rgba(5, 5, 17, 0) 70%);
}

.v0-root .card-hover {
  transition: transform 0.4s ease, box-shadow 0.4s ease, border-color 0.4s ease;
}

.v0-root .card-hover:hover {
  transform: translateY(-6px) scale(1.01);
  box-shadow: 0 0 25px rgba(0, 243, 255, 0.18);
  border-color: rgba(0, 243, 255, 0.25);
}

.v0-root .shooting-star {
  position: absolute;
  top: var(--top);
  left: var(--left);
  width: 2px;
  height: 90px;
  background: linear-gradient(180deg, rgba(154, 184, 214, 0.55), transparent);
  filter: drop-shadow(0 0 6px rgba(154, 184, 214, 0.38));
  transform: rotate(45deg);
  animation: v0-shoot var(--duration) ease-in-out infinite;
  animation-delay: var(--delay);
}

@keyframes v0-shoot {
  0% {
    opacity: 0;
    transform: translate3d(0, 0, 0) rotate(45deg);
  }
  10% {
    opacity: 1;
  }
  70% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate3d(300px, 150px, 0) rotate(45deg);
  }
}

.v0-root .flip-card {
  perspective: 1200px;
  position: relative;
  min-height: 240px;
}

.v0-root .flip-card-inner {
  position: relative;
  width: 100%;
  height: 100%;
  transition: transform 0.7s ease;
  transform-style: preserve-3d;
}

.v0-root .flip-card.tall {
  min-height: 280px;
}

.v0-root .reveal-card {
  position: relative;
  overflow: visible;
  min-height: 240px;
}

.v0-root .reveal-front {
  position: relative;
  z-index: 1;
  height: 100%;
  width: 100%;
}

.v0-root .reveal-back {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  transform: translateY(10px) scale(0.98);
  transition: transform 0.35s ease, opacity 0.35s ease;
  z-index: 5;
}

.v0-root .reveal-card:hover .reveal-back {
  opacity: 1;
  transform: translateY(-6px) scale(1.02);
}

.v0-root .flip-card:hover .flip-card-inner {
  transform: rotateY(180deg);
}

.v0-root .flip-face {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
  border-radius: 16px;
}

.v0-root .flip-back {
  transform: rotateY(180deg);
}

.v0-root .text-cyan-100 { color: #d0d9e4 !important; }
.v0-root .text-cyan-200 { color: #bdc8d6 !important; }
.v0-root .text-cyan-300 { color: #a7b5c5 !important; }
.v0-root .text-cyan-400 { color: #8fa0b2 !important; }
.v0-root .text-cyan-700 { color: #71829a !important; }
.v0-root .text-purple-400 { color: #b3a1d1 !important; }
.v0-root .text-pink-500 { color: #c9a5b9 !important; }
.v0-root .text-emerald-300 { color: #84b18a !important; }
`;

export default function V0Site({
  onToStudio,
  onToSynthwave,
  onToTerminal,
}: {
  onToStudio: () => void;
  onToSynthwave: () => void;
  onToTerminal: () => void;
}) {
  return (
    <div className="v0-root">
      <style>{V0_SCOPED_CSS}</style>

      <div className="fixed right-4 top-4 z-50 flex gap-2">
        <button
          type="button"
          onClick={onToStudio}
          aria-label="Switch to v3 (Studio)"
          title="Switch to v3 (Studio)"
          className="glass-card btn-glow rounded-lg px-3 py-1.5 font-mono text-xs text-cyan-200 transition hover:text-cyan-100"
        >
          v3
        </button>
        <button
          type="button"
          onClick={onToSynthwave}
          aria-label="Switch to v2 (Synthwave)"
          title="Switch to v2 (Synthwave)"
          className="glass-card btn-glow rounded-lg px-3 py-1.5 font-mono text-xs text-cyan-200 transition hover:text-cyan-100"
        >
          v2
        </button>
        <button
          type="button"
          onClick={onToTerminal}
          aria-label="Switch to v1 (Terminal)"
          title="Switch to v1 (Terminal)"
          className="glass-card btn-glow rounded-lg px-3 py-1.5 font-mono text-xs text-cyan-200 transition hover:text-cyan-100"
        >
          v1
        </button>
      </div>

      <main className="relative min-h-[300vh] overflow-x-hidden bg-black">
        <div
          className="fixed inset-0 z-0 bg-cover bg-center bg-no-repeat opacity-50"
          style={{ backgroundImage: "url('/v0/moonless-bg.png')" }}
        >
          <div className="absolute inset-0 bg-black/40" />
        </div>

        <V0SynthMoon />

        <div className="relative z-20 mx-auto w-full max-w-6xl space-y-8 px-6 pb-24 pt-80">
          <section className="glass-card card-hover mx-auto w-fit rounded-2xl p-8 shadow-[0_0_25px_rgba(122,166,199,0.12)]">
            <h1 className="glow-cyan text-center font-mono text-7xl font-extrabold tracking-tighter text-cyan-100">
              David O.
            </h1>
            <p className="mt-4 text-center font-mono text-2xl text-cyan-200">
              Austin, TX
            </p>
          </section>

          <section className="glass-card card-hover mx-auto w-full max-w-4xl rounded-2xl p-6 shadow-[0_0_25px_rgba(122,166,199,0.12)]">
            <p className="font-mono text-base leading-relaxed text-cyan-200">
              I&apos;m a CS student at the University of Texas at Austin, minoring in Statistics &amp; Data Science. My technical background spans AI/ML engineering and full-stack development. I&apos;m passionate about scalable solutions. I also type fast... (check the bottom of the page).
            </p>
          </section>

          <div className="grid items-start justify-items-center gap-8 md:grid-cols-3">
            <section className="glass-card card-hover w-full max-w-sm rounded-2xl p-8 shadow-[0_0_25px_rgba(122,166,199,0.12)]">
              <h2 className="glow-cyan mb-4 text-center font-mono text-3xl font-bold text-cyan-100">
                Projects
              </h2>
              <div className="space-y-4 font-mono text-cyan-200">
                <p>
                  1.{" "}
                  <a
                    href="https://illuminate.projectempower.io/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-cyan-300 hover:text-cyan-100 hover:underline"
                  >
                    Illuminate
                  </a>{" "}
                  [Next.js]
                </p>
                <p>
                  2.{" "}
                  <a
                    href="https://devpost.com/software/tender-d70yp5"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-cyan-300 hover:text-cyan-100 hover:underline"
                  >
                    Tendir
                  </a>{" "}
                  (Typescript)
                </p>
                <p>3. PintOS Kernel [C]</p>
                <p>
                  4.{" "}
                  <a
                    href="https://sciencehowitworks.wixsite.com/my-site-1"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-cyan-300 hover:text-cyan-100 hover:underline"
                  >
                    Project STEM Today
                  </a>{" "}
                  [HTML/CSS]
                </p>
              </div>
            </section>

            <section className="glass-card card-hover w-full max-w-sm rounded-2xl p-8 shadow-[0_0_25px_rgba(122,166,199,0.12)]">
              <h2 className="glow-cyan mb-4 text-center font-mono text-3xl font-bold text-cyan-100">
                Skills
              </h2>
              <div className="space-y-3 font-mono text-sm leading-relaxed text-cyan-200">
                <p>
                  <span className="text-cyan-300">Languages:</span> Python, Java, C, C++, SQL, JavaScript, [Tailwind] CSS, LaTeX, Spanish (Fluent)
                </p>
                <p>
                  <span className="text-cyan-300">Frameworks &amp; Libraries:</span> MongoDB, Next.js, React, Node.js, NumPy, Matplotlib, Bootstrap
                </p>
                <p>
                  <span className="text-cyan-300">Tools &amp; Technologies:</span> Supabase, Google Cloud VM, Cloudflare R2, Git, Google Analytics (GA4), Google Tag Manager, Excel
                </p>
              </div>
            </section>

            <section className="glass-card card-hover w-full max-w-sm rounded-2xl p-8 shadow-[0_0_25px_rgba(122,166,199,0.12)]">
              <h2 className="glow-cyan mb-4 text-center font-mono text-3xl font-bold text-cyan-100">
                Contact
              </h2>
              <div className="space-y-2 font-mono text-cyan-200">
                <a
                  href="https://github.com/spinkicks"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-cyan-300 hover:text-cyan-100 hover:underline"
                >
                  GitHub
                </a>
                <a
                  href="https://www.linkedin.com/in/calmguy/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-cyan-300 hover:text-cyan-100 hover:underline"
                >
                  LinkedIn
                </a>
                <a
                  href="https://monkeytype.com/profile/Dipslox"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-cyan-300 hover:text-cyan-100 hover:underline"
                >
                  MonkeyType (#500 Global)
                </a>
                <a
                  href="https://open.spotify.com/user/cxxo2nymwpjcgw7kz5cttbrhj?si=8a890bb5b6584942"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-cyan-300 hover:text-cyan-100 hover:underline"
                >
                  Spotify
                </a>
              </div>
            </section>
          </div>

          <section className="glass-card card-hover space-y-6 rounded-2xl p-8 shadow-[0_0_25px_rgba(122,166,199,0.12)]">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="glow-cyan font-mono text-4xl font-bold text-cyan-100">
                Experience
              </h2>
              <p className="font-mono text-sm text-cyan-200">
                Highlights of my recent work.
              </p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="reveal-card">
                <div className="reveal-front glass-card flex h-full w-full flex-col justify-between rounded-xl border border-cyan-500/20 p-5">
                  <h3 className="font-mono text-2xl text-cyan-100">
                    Mercor Intelligence
                  </h3>
                  <p className="mt-1 font-mono text-sm text-cyan-300">
                    AI/ML Intern · Feb 2025 – Apr 2025
                  </p>
                </div>
                <div className="reveal-back glass-card h-full w-full rounded-xl border border-cyan-500/20 p-6">
                  <ul className="space-y-2 font-mono text-sm leading-relaxed text-cyan-200">
                    <li>
                      Engineered Python scripts to analyze model failures and optimize training data for a leading LLM; formatted datasets in LaTeX.
                    </li>
                    <li>
                      Applied discrete math/stats/calculus to improve evaluation workflows.
                    </li>
                    <li>
                      Drove ~0.5% accuracy gain via targeted analysis of frequent errors.
                    </li>
                  </ul>
                </div>
              </div>

              <div className="reveal-card">
                <div className="reveal-front glass-card flex h-full w-full flex-col justify-between rounded-xl border border-cyan-500/20 p-5">
                  <h3 className="font-mono text-2xl text-cyan-100">
                    University of Houston
                  </h3>
                  <p className="mt-1 font-mono text-sm text-cyan-300">
                    ML Researcher &amp; SWE Intern · May 2023 – Aug 2023
                  </p>
                </div>
                <div className="reveal-back glass-card h-full w-full rounded-xl border border-cyan-500/20 p-6">
                  <ul className="space-y-2 font-mono text-sm leading-relaxed text-cyan-200">
                    <li>
                      Built/analyzed traffic simulations (Python, SUMO, Flow) to study flow phenomena and paradoxes.
                    </li>
                    <li>
                      Used TraCI API to control simulations and collect data validating real-world models.
                    </li>
                  </ul>
                </div>
              </div>

              <div className="reveal-card sm:col-span-2">
                <div className="reveal-front glass-card flex h-full w-full flex-col justify-between rounded-xl border border-cyan-500/20 p-5">
                  <h3 className="font-mono text-2xl text-cyan-100">
                    Project: Empower
                  </h3>
                  <p className="mt-1 font-mono text-sm text-cyan-300">
                    Chief Operations Officer · Aug 2022 – Jan 2024
                  </p>
                </div>
                <div className="reveal-back glass-card h-full w-full rounded-xl border border-cyan-500/20 p-6">
                  <ul className="space-y-2 font-mono text-sm leading-relaxed text-cyan-200">
                    <li>
                      Scaled a 501c3 to 100+ members across 10+ chapters; led chapter teams.
                    </li>
                    <li>Orchestrated a $100k DevPost hackathon.</li>
                    <li>
                      Collaborated on Next.js frontend and Node/Supabase/SQL backend.
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </section>

          <V0TypingTest />
        </div>
      </main>
    </div>
  );
}
