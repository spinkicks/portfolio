import type { Metadata } from "next";
import {
  Cormorant_Garamond,
  DM_Serif_Display,
  Geist,
  Geist_Mono,
  Inter,
  JetBrains_Mono,
  Monoton,
  Space_Grotesk,
} from "next/font/google";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";

// configure sans-serif font with css variable for global use
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// configure monospace font with css variable, global use
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// display face for headings; wide and tight enough to carry the synthwave type
const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["700"],
  preload: false,
});

// Display face for the hero. Monoton draws its own inline stroke, which is what
// makes it read as tubing once it's lit rather than as text wearing a glow.
const monoton = Monoton({
  variable: "--font-monoton",
  subsets: ["latin"],
  weight: "400",
  preload: false,
});

// High-contrast editorial serif for Studio DAVID hero backdrop
const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["500", "600"],
  style: ["normal"],
});

// Authoritative upright Harvey-style display serif for monolith & editorial headlines
const dmSerifDisplay = DM_Serif_Display({
  variable: "--font-harvey",
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal"],
});

// Exact deckerj.com hero floating glyph fonts (JetBrains Mono 500 + Inter 300)
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["500"],
  preload: false,
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["300"],
  preload: false,
});

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://terrify.vercel.app");

// metadata for seo and social sharing (title, description, favicon, image)
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "David Ordonez | Software Engineer & Applied AI",
  description:
    "UT Austin computer science student building evaluated AI systems, agentic developer tools, and interactive engineering software.",
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    shortcut: "/favicon.svg",
  },
  openGraph: {
    type: "website",
    title: "David Ordonez | Software Engineer & Applied AI",
    description:
      "Evaluated AI systems, agentic developer tools, and interactive engineering software.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "David Ordonez — Computer Science, UT Austin",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "David Ordonez | Software Engineer & Applied AI",
    description:
      "Evaluated AI systems, agentic developer tools, and interactive engineering software.",
    images: ["/og-image.png"],
  },
};

// root layout wrapper for entire app with font variables and analytics
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `if("scrollRestoration" in history){history.scrollRestoration="manual";}window.scrollTo(0,0);`,
          }}
        />
      </head>
      <body
        suppressHydrationWarning
        className={`${geistSans.variable} ${geistMono.variable} ${spaceGrotesk.variable} ${monoton.variable} ${cormorant.variable} ${dmSerifDisplay.variable} ${jetbrainsMono.variable} ${inter.variable} antialiased`}
      >
        {/* render all content on page */}
        {children}
        {/* vercel analytics for tracking page views and web vitals */}
        <Analytics />
      </body>
    </html>
  );
}
