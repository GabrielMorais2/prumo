"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type Confirmation = { title: string; description?: string; destructive?: boolean; label?: string };
const ConfirmationContext = createContext<(confirmation: Confirmation) => Promise<boolean>>(async () => false);

export function useConfirmation() {
  return useContext(ConfirmationContext);
}

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const pending = useRef<{ resolve: (confirmed: boolean) => void; focus: HTMLElement | null }>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  function ask(options: Confirmation) {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      pending.current = { resolve, focus: document.activeElement instanceof HTMLElement ? document.activeElement : null };
      setConfirmation(options);
    });
  }

  function answer(confirmed: boolean) {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    previousFocus.current = current.focus;
    setConfirmation(undefined);
    current.resolve(confirmed);
  }

  return (
    <ConfirmationContext.Provider value={ask}>
      {children}
      <Dialog open={Boolean(confirmation)} onOpenChange={(open) => { if (!open) answer(false); }}>
        {confirmation && (
          <DialogContent stacked
            onEscapeKeyDown={(event) => { event.preventDefault(); answer(false); }}
            onInteractOutside={(event) => event.preventDefault()} onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = previousFocus.current;
            previousFocus.current = null;
            if (target?.isConnected) target.focus();
          }}>
            <span className="mb-3 grid size-10 place-items-center rounded-full bg-warning-mark/15 text-warning"><AlertTriangle className="size-5" aria-hidden /></span>
            <DialogTitle>{confirmation.title}</DialogTitle>
            <DialogDescription className="mt-2 text-body text-muted-foreground">
              {confirmation.description ?? "Confira a operação antes de confirmar."}
            </DialogDescription>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => answer(false)}>Cancelar</Button>
              <Button type="button" variant={confirmation.destructive ? "destructive" : "default"} onClick={() => answer(true)}>
                {confirmation.label ?? "Confirmar"}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </ConfirmationContext.Provider>
  );
}
