/**
 * Portfolio data for Studio v3.
 * Curated into 9 image-backed projects for the DitherHelixCarousel and
 * 2 text-only projects for the accompanying hairline grid (expandable over time).
 */

export const identity = {
  name: "David Ordonez",
  degree: "Computer Science",
  school: "The University of Texas at Austin",
  minor: "Data Science",
  classYear: "'28",
  location: "Austin, TX",
  email: "fear@utexas.edu",
  links: [
    { label: "GitHub", href: "https://github.com/spinkicks" },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/calmguy/" },
    { label: "X", href: "https://x.com/audiuphile" },
    { label: "Devpost", href: "https://devpost.com/davidos" },
  ],
} as const;

export type ProtoExperience = {
  company: string;
  role: string;
  period: string;
  line: string;
  href?: string;
};

export const protoExperiences: ProtoExperience[] = [
  {
    company: "IEXDevs",
    role: "Technical Officer",
    period: "2026 — Present",
    line: "Leading architecture across 15+ engineers building UTMAX and UTMap.",
    href: "https://iexdevs.com/",
  },
  {
    company: "Alpha AI",
    role: "AI Engineering Intern",
    period: "Summer 2026",
    line: "Shipped five AI and full-stack products across Rust, TypeScript, and Python.",
  },
  {
    company: "Mercor",
    role: "AI Quality & Math Contractor",
    period: "2025 — 2026",
    line: "Frontier model UI evaluation and 400 verified mathematical derivations.",
  },
  {
    company: "Chakra Labs",
    role: "AI Trajectory Contractor",
    period: "2025 — 2026",
    line: "Multimodal desktop automation trajectories at 98% acceptance.",
  },
  {
    company: "Virgilio Acoustics",
    role: "Founder",
    period: "2026 — Present",
    line: "Bespoke acoustic design practice turned browser CAD platform.",
    href: "https://www.virgilio.systems/",
  },
  {
    company: "Project: Empower",
    role: "COO & Full-Stack Lead",
    period: "2022 — 2024",
    line: "Co-built Illuminate (1M+ pageviews) and scaled 60+ national chapters.",
  },
  {
    company: "University of Houston",
    role: "ML Research Intern",
    period: "Summer 2023",
    line: "Reinforcement learning vs. actuated traffic signal control across 12 networks.",
  },
];

export type ProtoProject = {
  name: string;
  discipline: string;
  year: string;
  line: string;
  details?: string[];
  href?: string;
  secondary?: { label: string; href: string };
  image?: string;
  /** Natural screenshot dimensions [width, height] for uncropped full-screen rendering */
  imageSize?: [number, number];
  /** Optional object-position to frame cleanly (e.g. cropping Win32 chrome) */
  objectPosition?: string;
};

/** 9 image-backed works displayed in the DitherHelixCarousel */
export const carouselWorks: ProtoProject[] = [
  {
    name: "Alta Systems",
    discipline: "Hi-Fi Audio · Web",
    year: "2026",
    line: "Custom home theater and architectural sound systems studio in Austin.",
    details: [
      "Custom home theater and architectural sound systems studio based in Austin, Texas.",
      "Designed and engineered the public web showcase pairing editorial typography with bespoke acoustic system work and client inquiries.",
    ],
    href: "https://altaatx.vercel.app/",
    image: "/projects/alta.png",
    imageSize: [2878, 1554],
    objectPosition: "center",
  },
  {
    name: "Virgilio Acoustics",
    discipline: "Acoustic Design · Studio",
    year: "2026",
    line: "Bespoke acoustic design practice and custom sound system engineering.",
    details: [
      "Founded a custom-audio business serving 10+ Austin clients ($14K revenue, $5K profit); converted recurring enclosure-design workflows into Subwoofer Central, a browser CAD and acoustic simulation platform.",
      "Combined a Next.js and TypeScript marketing site with Vercel Analytics and a password-protected Neon and Vercel Blob administration workflow, reaching 500+ site visitors.",
    ],
    href: "https://www.virgilio.systems/",
    image: "/projects/virgil.png",
    imageSize: [2880, 1554],
    objectPosition: "center",
  },
  {
    name: "Astronom",
    discipline: "Agentic Platform · HackTX",
    year: "2026",
    line: "Autonomous AI agent builder and workflow orchestration platform.",
    details: [
      "Autonomous AI agent builder and workflow orchestration platform created for HackTX 2026 (2nd Place, Agents Track).",
      "Built around natural-language agent creation, reusable workflow templates, observability, and security controls.",
    ],
    href: "https://github.com/IEXDevs/HACKTX26/",
    image: "/projects/astronom.png",
    imageSize: [1800, 973],
    objectPosition: "center",
  },
  {
    name: "Subwoofer Central",
    discipline: "3D CAD · Acoustics",
    year: "2026",
    line: "Browser-based Three.js loudspeaker CAD and Thiele/Small acoustic simulator.",
    details: [
      "Built and launched a browser-based 3D loudspeaker enclosure CAD workstation reaching 1,000+ unique visitors; engineered parametric 3D modeling for custom driver sizes via Three.js (@react-three/fiber) with 2D cut-sheet nesting.",
      "Developed a pure-TypeScript acoustics simulation solver modeling sealed, ported, and passive-radiator alignments from Thiele/Small parameters; plotted SPL, excursion vs. Xmax, port velocity, group delay, and impedance via uPlot.",
      "Automated 5,068 Vitest test cases validating acoustic formulas and offloaded CSG mesh boolean operations to Web Workers to keep real-time 3D re-renders responsive.",
    ],
    href: "https://www.subwoofer.live/",
    image: "/projects/subwoofercentral.png",
    imageSize: [2854, 1622],
    objectPosition: "center",
  },
  {
    name: "UTMAX",
    discipline: "Schedule Solver · MCP",
    year: "2026",
    line: "Conflict-free schedule engine across 106k+ sections with 20-tool IDE MCP.",
    details: [
      "Engineered a conflict-free course schedule planner for UT Austin (106k+ sections across 9 terms); integrated walking-time constraints and a Chrome extension providing a side-by-side registration queue with live UT Direct sync.",
      "Architected the npm-published @iexdevs/utmax-mcp server exposing 20 agent tools across public APIs; built multi-client installers across 10 IDEs (74 automated tests) and passwordless Web3 SIWE/OAuth authentication.",
    ],
    href: "https://www.utmax.tech/",
    image: "/projects/utmax.png",
    imageSize: [1024, 552],
    objectPosition: "top",
  },
  {
    name: "keyAC",
    discipline: "C++20 · Win32",
    year: "2026",
    line: "Zero-dependency Win32 input engine with stochastic AR(1) and QPC timing.",
    details: [
      "Engineered a native Win32 autoclicker in C++20; synthesized low-latency mouse events via SendInput, driven by a hybrid timer (PreciseWaiter) pairing high-resolution waitable timers with a 2ms QPC spin-wait tail to bypass 15.6ms OS quantization.",
      "Modeled human clicking dynamics using an AR(1) log-normal process with Ito drift correction, an Ornstein-Uhlenbeck mean-reverting SDE, and Beta(7,13) press duty cycles inside a zero-dependency double-buffered GDI UI.",
    ],
    image: "/projects/keyac.png",
    imageSize: [996, 1338],
    objectPosition: "50% 24%",
  },
  {
    name: "UTMap",
    discipline: "3D Geospatial",
    year: "2026",
    line: "3D UT Austin campus explorer with 350 buildings and live shuttle telemetry.",
    details: [
      "Built an interactive 3D campus explorer with automatic Mapbox-to-MapLibre failover; mapped 350 campus facilities and 50 ArcGIS layers alongside a live building hours engine (UT LibCal and 42 curated schedules).",
      "Implemented multi-stop routing (up to 8 stops) with a 4-tier provider fallback chain and real-time GTFS-RT shuttle tracking across 7 transit routes.",
    ],
    href: "https://www.utmap.app/",
    image: "/projects/utmap.png",
    imageSize: [2880, 1620],
    objectPosition: "85% center",
  },
  {
    name: "Audio SLM",
    discipline: "Fine-Tuned LLM",
    year: "2026",
    line: "1.7B Qwen3 model routing acoustic math to an 80-tool Python solver (94.4% acc).",
    details: [
      "Fine-tuned a 1.7B-parameter Qwen3 model via QLoRA embedding niche electro-acoustic knowledge; engineered a 4-way routing contract (calculate, defer_measurement, abstain, explain) dispatching numeric queries to an 80-tool Python Formula Core.",
      "Curated 4,200+ JSONL training rows from DIY audio forums and literature; achieved 94.4% headline accuracy and 98.12% argument validity across 319 held-out items, cutting invalid calculation responses from ~69% to 5.6% (400+ model downloads).",
    ],
    href: "https://huggingface.co/audiuphile/blazing-audio-slm-v7-4-dev",
    secondary: {
      label: "Dataset",
      href: "https://huggingface.co/datasets/audiuphile/blazing-audio-slm-v7-4-dataset-dev",
    },
    image: "/projects/audioSLM.png",
    imageSize: [2842, 1552],
    objectPosition: "top",
  },
  {
    name: "Blazing Audio",
    discipline: "Web Audio · EdTech",
    year: "2026",
    line: "Interactive Brilliant-style audio engineering learning platform with 24 Web Audio exercises.",
    details: [
      "Built a Brilliant-style interactive learning platform for home audio systems (selected as a Top 10 company-wide engineering demo at Alpha AI); shipped 13 lessons and 50 graded problems across 24 custom interaction types.",
      "Engineered deterministic client-side exercise grading, Leitner spaced repetition across a 17-concept acyclic dependency graph, and Firebase Gen2 Cloud Functions with structured semantic grading.",
    ],
    href: "https://blazing-audio-alpha.web.app/",
    image: "/projects/blazingaudio.png",
    imageSize: [2832, 1556],
  },
];

/** Text-only projects shown in the hairline directory grid alongside the helix */
export const gridWorks: ProtoProject[] = [
  {
    name: "Speedrun",
    discipline: "Rust · Adaptive Testing",
    year: "2026",
    line: "Anki Rust core extended with IRT readiness scoring across Windows and Android.",
    details: [
      "Extended Anki's Rust engine with six Protobuf RPC endpoints cross-compiled via PyO3 for Windows MSI and JNI AAR for Android, sharing a single SvelteKit UI.",
      "Engineered FSRS retrievability with Wilson 95% confidence intervals, IRT exam readiness bands, an interactive SVG prerequisite map, and BM25 + SymPy CAS question verification.",
    ],
    href: "https://github.com/spinkicks/speedrun/releases/tag/v0.1.0-early",
  },
  {
    name: "Turing Ranking Engine",
    discipline: "C++17 · Systems",
    year: "2026",
    line: "Sub-250ms C++17 runtime ranker hitting 99.67% local pairwise accuracy.",
    details: [
      "Built a C++17 systems engine ranking seven ring-tape Turing machines by runtime within a single-core, 250 ms, 64 MiB budget (90.1% instructor test accuracy, 99.67% across 20,601 local comparisons).",
      "Accelerated simulation via repeating-tape detection, stationary-head batching, and a 16 MiB memory-mapped equivalence cache.",
    ],
  },
];

export const featuredWorks: ProtoProject[] = carouselWorks.slice(0, 4);
export const archiveWorks: ProtoProject[] = [...carouselWorks.slice(4), ...gridWorks];
export const protoProjects: ProtoProject[] = [...carouselWorks, ...gridWorks];

export type ProtoAward = {
  title: string;
  issuer: string;
  year: string;
  note?: string;
};

export const protoAwards: ProtoAward[] = [
  {
    title: "2nd Place, HackTX 2026",
    issuer: "Agents Track",
    year: "2026",
    note: "Awarded 2nd place in the HackTX 2026 Agents Track for an autonomous multi-agent system.",
  },
  {
    title: "1st Place, FinTech Hackathon",
    issuer: "Fintectual · 40+ teams",
    year: "2025",
  },
  {
    title: "Grand Prize, Synovate",
    issuer: "Synertech · 80+ teams",
    year: "2025",
  },
  {
    title: "Eagle Scout",
    issuer: "Boy Scouts of America",
    year: "2024",
  },
  {
    title: "President's Volunteer Service Award",
    issuer: "Gold",
    year: "2023",
  },
];
