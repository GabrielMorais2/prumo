import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const merge = extendTailwindMerge({
  extend: { classGroups: {
    "font-size": [{ text: ["display", "page", "section", "card-title", "value", "value-lg", "body", "label", "caption", "small"] }],
    rounded: [{ rounded: ["control", "card", "popover", "dialog", "action"] }],
  } },
});

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}

// This check can be removed, it is just for tutorial purposes
export const hasEnvVars =
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
