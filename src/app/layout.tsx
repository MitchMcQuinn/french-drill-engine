import type { Metadata, Viewport } from "next";
import "./globals.css";
import { NavShell } from "@/components/NavShell";

export const metadata: Metadata = {
  title: "French Drill Engine — Adaptive Syntax & Conjugation Trainer",
  description:
    "Adaptive French syntax and conjugation trainer for auxiliary selection, past participle agreement, clitic pronoun clustering, and clause transformations.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "French Drill",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#000000",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className="dark">
      <body className="min-h-screen antialiased bg-black text-white selection:bg-white selection:text-black">
        <NavShell>{children}</NavShell>
      </body>
    </html>
  );
}
