import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap text-body font-medium transition-colors duration-quick focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-[18px] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "rounded-action bg-action text-primary-foreground hover:bg-action-hover active:bg-action-active",
        destructive:
          "rounded-control bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-hover",
        outline:
          "rounded-control border border-input bg-surface text-foreground hover:bg-surface-hover active:bg-divider",
        secondary:
          "rounded-control bg-secondary text-secondary-foreground hover:bg-surface-hover active:bg-divider",
        ghost: "rounded-control text-foreground hover:bg-surface-hover active:bg-divider",
        link: "rounded-control text-primary-ink underline-offset-4 hover:underline",
      },
      size: {
        default: "h-control px-4",
        sm: "h-8 px-3 text-label",
        lg: "h-12 px-6",
        icon: "size-control",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        title={props.title ?? (size === "icon" ? props["aria-label"] : undefined)}
        {...props}
      >
        {asChild ? children : <>{loading && <LoaderCircle className="motion-safe:animate-spin" aria-hidden />}{children}</>}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
