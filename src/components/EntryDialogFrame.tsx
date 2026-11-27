import type { ReactNode } from "react";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function EntryDialogFrame({ embedded, title, description, saving, children }: {
  embedded?: boolean;
  title: string;
  description: string;
  saving: boolean;
  children: ReactNode;
}) {
  if (embedded) return <>{children}</>;
  return (
    <DialogContent onEscapeKeyDown={(event) => { if (saving) event.preventDefault(); }} onInteractOutside={(event) => event.preventDefault()}>
      <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
      <DialogDescription className="sr-only">{description}</DialogDescription>
      {children}
    </DialogContent>
  );
}
