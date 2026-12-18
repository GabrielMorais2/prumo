"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export function DialogTitle({className, ...props}: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("pr-10 font-display text-section font-semibold", className)} {...props} />;
}
export const DialogDescription = DialogPrimitive.Description;

export function DialogContent({ className, children, dismissible = true, stacked = false, appearance, ...props }: ComponentProps<typeof DialogPrimitive.Content> & { dismissible?: boolean; stacked?: boolean; appearance?: "entry" }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={cn("dialog-overlay fixed inset-0", stacked ? "z-confirm-overlay" : "z-overlay")} />
      <DialogPrimitive.Content
        className={cn(appearance==="entry" ? "dialog-content entry-dialog fixed border border-border bg-surface text-foreground shadow-dialog" : "dialog-content fixed left-1/2 top-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-dialog border border-border bg-surface p-5 text-foreground shadow-dialog sm:p-6", stacked ? "z-confirm-dialog" : "z-dialog", className)}
        {...props}
      >
        {children}
        {dismissible && <DialogPrimitive.Close asChild>
          <Button type="button" variant="ghost" size="icon" className="absolute right-2 top-2 text-icon" aria-label="Fechar diálogo"><X aria-hidden /></Button>
        </DialogPrimitive.Close>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
