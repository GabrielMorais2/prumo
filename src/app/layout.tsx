import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/noto-sans";
import "@fontsource-variable/maven-pro";
import "./design-tokens.css";
import "./globals.css";
import AppearanceProvider from "@/components/AppearanceProvider";
import { appName, brandMarkUrl } from "@/lib/appearance";

export const metadata: Metadata = {
  applicationName: appName,
  title: appName,
  icons: { icon: { url: brandMarkUrl, type: "image/svg+xml", sizes: "any" } },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body><AppearanceProvider>{children}</AppearanceProvider></body>
    </html>
  );
}
