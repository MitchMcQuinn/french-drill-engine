import type { Metadata, Viewport } from "next";
import "./globals.css";
import { NavShell } from "@/components/NavShell";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

export const metadata: Metadata = {
  applicationName: "French Drill Engine",
  title: "French Drill Engine — Adaptive Syntax & Conjugation Trainer",
  description:
    "Adaptive French syntax and conjugation trainer for auxiliary selection, past participle agreement, clitic pronoun clustering, and clause transformations.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "French Drill",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192" }],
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
        <ServiceWorkerRegister />
        <NavShell>{children}</NavShell>
      </body>
    </html>
  );
}
