"use client";

import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { ConfirmationProvider } from "@/components/ui/confirm-dialog";

export default function AppearanceProvider({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem enableColorScheme storageKey="minhas-financas-appearance" disableTransitionOnChange>
      <ConfirmationProvider>{children}</ConfirmationProvider>
    </ThemeProvider>
  );
}
