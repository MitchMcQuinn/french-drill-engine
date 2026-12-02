import type { Metadata, Viewport } from "next";
import "./globals.css";
import { NavShell } from "@/components/NavShell";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import {
  APP_DESCRIPTION,
  APP_DOCUMENT_TITLE,
  APP_NAME,
} from "@/lib/brand";
import { silkscreen } from "@/lib/fonts";

export const metadata: Metadata = {
  applicationName: APP_NAME,
  title: APP_DOCUMENT_TITLE,
  description: APP_DESCRIPTION,
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: APP_NAME,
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
    <html lang="fr" className={`dark ${silkscreen.variable}`}>
      <body className="min-h-screen antialiased bg-black text-white selection:bg-white selection:text-black">
        <ServiceWorkerRegister />
        <NavShell>{children}</NavShell>
      </body>
    </html>
  );
}
