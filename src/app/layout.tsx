import type { Metadata, Viewport } from "next";
import "./globals.css";
import { NavShell } from "@/components/NavShell";

export const metadata: Metadata = {
  title: "French Drill Engine — Adaptive Syntax & Conjugation Trainer",
  description:
    "Hybrid deterministic 6-stage dependency engine + Gemini LLM layer for French auxiliary selection, past participle agreement, clitic clustering, and clause transformations.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "French Drill",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#4f46e5",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr">
      <body className="min-h-screen antialiased bg-slate-50 text-slate-900">
        <NavShell>{children}</NavShell>
      </body>
    </html>
  );
}
