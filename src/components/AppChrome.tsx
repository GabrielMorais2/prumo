import { PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { Fragment, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { appName, brandMarkUrl } from "@/lib/appearance";

export function BrandMark() {
  return <Image src={brandMarkUrl} alt="" width={40} height={40} className="shrink-0" unoptimized />;
}

export function ApplicationSidebar<T extends string>({ profile,items, current, onNavigate, collapsed, onToggle }: {
  profile?:string;
  items: readonly { id: T; label: string; icon: LucideIcon }[];
  current: T;
  onNavigate: (id: T) => void;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <aside className="hidden border-b border-border bg-sidebar px-4 py-3 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-b-0 lg:border-r lg:px-3 lg:py-5">
      <div className={cn("mb-3 flex items-center gap-3 lg:mb-8", collapsed && "lg:justify-center")}>
        <BrandMark />
        <span className={cn("font-display text-section font-semibold tracking-tight", collapsed && "lg:sr-only")}>{appName}</span>
      </div>
      {!collapsed&&<p className="mb-4 truncate px-3 text-sm">{profile}</p>}<nav className="grid grid-cols-3 gap-1 sm:grid-cols-5 lg:grid-cols-1 lg:gap-1.5" aria-label="Menu principal">
        <p className={cn("hidden px-3 pb-1 text-caption text-muted-foreground lg:block", collapsed && "lg:hidden")}>Finanças</p>
        {items.map(({ id, label, icon: Icon }) => (
          <Fragment key={id}>
            {id === "investments" && <p className={cn("mt-4 hidden px-3 pb-1 text-caption text-muted-foreground lg:block", collapsed && "lg:hidden")}>Planejamento e patrimônio</p>}
            {id === "categories" && <p className={cn("mt-4 hidden px-3 pb-1 text-caption text-muted-foreground lg:block", collapsed && "lg:hidden")}>Gerenciamento</p>}
            <div className="group relative">
              <Button type="button" variant="ghost" aria-current={current === id ? "page" : undefined} aria-label={label}
                onClick={() => onNavigate(id)}
                className={cn("h-control w-full flex-col gap-0.5 px-1 text-caption text-text-secondary lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-body [&_svg]:size-5",
                  collapsed && "lg:justify-center lg:px-0",
                  current === id && "bg-primary-subtle text-primary-ink hover:bg-primary-subtle hover:text-primary-ink")}>
                <Icon aria-hidden strokeWidth={1.75} /><span className={cn(collapsed && "lg:hidden")}>{label}</span>
              </Button>
              {collapsed && <span aria-hidden className="pointer-events-none absolute left-full top-1/2 z-tooltip ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-control border border-border bg-popover px-3 py-2 text-caption text-foreground opacity-0 shadow-popover transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 lg:block">{label}</span>}
            </div>
          </Fragment>
        ))}
      </nav>
      <div className={cn("mt-auto hidden border-t border-divider pt-3 lg:block", collapsed && "lg:flex lg:justify-center")}>
        <Button type="button" variant="ghost" size={collapsed ? "icon" : "default"} aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          onClick={onToggle} aria-expanded={!collapsed} className={cn(!collapsed && "w-full justify-start text-text-secondary")}>
          <ToggleIcon aria-hidden />{!collapsed && "Recolher menu"}
        </Button>
      </div>
    </aside>
  );
}

export function PageHeader({ title, children }: { title: string; children: ReactNode }) {
  return <header className="flex min-h-header flex-wrap items-center justify-between gap-3 pb-2">
    <h1 className="text-page font-semibold tracking-tight">{title}</h1>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </header>;
}
