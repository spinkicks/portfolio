/**
 * Distilled portfolio data for the Studio showcase sections.
 * Curated into 4 monumental featured works (horizontal runway) and
 * 7 archive works (minimal index list with hover previews).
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
  href?: string;
  image?: string;
  /** Optional object-position to frame cleanly (e.g. cropping Win32 chrome) */
  objectPosition?: string;
};

/** Exactly 4 featured works for the horizontal sideways-scrolling runway */
export const featuredWorks: ProtoProject[] = [
  {
    name: "Alta Systems",
    discipline: "Hi-Fi Audio · Web",
    year: "2026",
    line: "Custom home theater and architectural sound systems studio in Austin.",
    href: "https://altaatx.vercel.app/",
    image: "/projects/alta.png",
    objectPosition: "center",
  },
  {
    name: "Virgilio Acoustics",
    discipline: "Acoustic Design · Studio",
    year: "2026",
    line: "Bespoke acoustic design practice and custom sound system engineering.",
    href: "https://www.virgilio.systems/",
    image: "/projects/virgil.png",
    objectPosition: "center",
  },
  {
    name: "Astronom",
    discipline: "Agentic Platform · HackTX",
    year: "2026",
    line: "Autonomous AI agent builder and workflow orchestration platform.",
    href: "https://github.com/IEXDevs/HACKTX26/",
    image: "/projects/astronom.png",
    objectPosition: "center",
  },
  {
    name: "Subwoofer Central",
    discipline: "3D CAD · Acoustics",
    year: "2026",
    line: "Browser-based Three.js loudspeaker CAD and Thiele/Small acoustic simulator.",
    href: "https://www.subwoofer.live/",
    image: "/projects/subwoofercentral.png",
    objectPosition: "center",
  },
];

/** Remaining 7 works for the clean minimal list with hover preview & direct click */
export const archiveWorks: ProtoProject[] = [
  {
    name: "UTMAX",
    discipline: "Schedule Solver · MCP",
    year: "2026",
    line: "Conflict-free schedule engine across 106k+ sections with 20-tool IDE MCP.",
    href: "https://www.utmax.tech/",
    image: "/projects/utmax.png",
    objectPosition: "top",
  },
  {
    name: "keyAC",
    discipline: "C++20 · Win32",
    year: "2026",
    line: "Zero-dependency Win32 input engine with stochastic AR(1) and QPC timing.",
    image: "/projects/keyac.png",
    objectPosition: "50% 24%",
  },
  {
    name: "UTMap",
    discipline: "3D Geospatial",
    year: "2026",
    line: "3D UT Austin campus explorer with 350 buildings and live shuttle telemetry.",
    href: "https://www.utmap.app/",
    image: "/projects/utmap.png",
    objectPosition: "85% center",
  },
  {
    name: "Audio SLM",
    discipline: "Fine-Tuned LLM",
    year: "2026",
    line: "1.7B Qwen3 model routing acoustic math to an 80-tool Python solver (94.4% acc).",
    href: "https://huggingface.co/audiuphile/blazing-audio-slm-v7-4-dev",
    image: "/projects/audioSLM.png",
    objectPosition: "top",
  },
  {
    name: "Speedrun",
    discipline: "Rust · Adaptive Testing",
    year: "2026",
    line: "Anki Rust core extended with IRT readiness scoring across Windows and Android.",
    href: "https://github.com/spinkicks/speedrun/releases/tag/v0.1.0-early",
  },
  {
    name: "Turing Ranking Engine",
    discipline: "C++17 · Systems",
    year: "2026",
    line: "Sub-250ms C++17 runtime ranker hitting 99.67% local pairwise accuracy.",
  },
  {
    name: "Blazing Audio",
    discipline: "Web Audio · EdTech",
    year: "2026",
    line: "Interactive Brilliant-style audio engineering learning platform with 24 Web Audio exercises.",
    href: "https://blazing-audio-alpha.web.app/",
    image: "/projects/blazingaudio.png",
  },
];

export const protoProjects: ProtoProject[] = [...featuredWorks, ...archiveWorks];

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
