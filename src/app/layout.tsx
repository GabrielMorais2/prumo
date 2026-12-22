import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/noto-sans";
import "@fontsource-variable/maven-pro";
import "./design-tokens.css";
import "./globals.css";
import AppearanceProvider from "@/components/AppearanceProvider";
import { appName, brandMarkUrl } from "@/lib/appearance";
import ServiceWorkerRegistration from "@/components/ServiceWorkerRegistration";

export const metadata: Metadata = {
  applicationName: appName,
  title: appName,
  description: "Gerenciador financeiro pessoal.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: appName, statusBarStyle: "default" },
  icons: { icon: { url: brandMarkUrl, type: "image/svg+xml", sizes: "any" }, apple: brandMarkUrl },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#7C4DFF" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body><AppearanceProvider>{children}</AppearanceProvider><ServiceWorkerRegistration /></body>
    </html>
  );
}
