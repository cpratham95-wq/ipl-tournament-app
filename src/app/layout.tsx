import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tournament Hub",
  description: "Cricket & football records — live scores and standings",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Tournament" },
};

export const viewport: Viewport = {
  themeColor: "#0c1222",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased pb-20">
        <header className="sticky top-0 z-40 border-b border-white/10 bg-[var(--bg)]/95 backdrop-blur">
          <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3">
            <Link href="/" className="text-lg font-bold tracking-tight">
              Tournament
            </Link>
            <nav className="flex gap-3 text-sm text-[var(--muted)]">
              <Link href="/matches" className="hover:text-white">
                Matches
              </Link>
              <Link href="/players" className="hover:text-white">
                Players
              </Link>
              <Link href="/setup" className="hover:text-white">
                Teams
              </Link>
              <Link href="/scorer" className="text-[var(--accent)] hover:underline">
                Score
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-lg px-4 py-4">{children}</main>
      </body>
    </html>
  );
}