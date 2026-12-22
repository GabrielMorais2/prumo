"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, Download, LogOut, Monitor, Moon, Settings, Sun, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

const choices = [
  { value: "light", label: "Claro", Icon: Sun },
  { value: "dark", label: "Escuro", Icon: Moon },
  { value: "system", label: "Sistema", Icon: Monitor },
];

export function AppearanceMenu({ email, onSignOut,avatar }: { avatar?:string; email?: string; onSignOut?: () => void }) {
  const router=useRouter();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [installPrompt,setInstallPrompt]=useState<Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>}>();
  const [installed,setInstalled]=useState(false);
  const [ios,setIos]=useState(false);
  useEffect(()=>{
    const standalone=window.matchMedia("(display-mode: standalone)").matches || ("standalone" in window.navigator && Boolean((window.navigator as Navigator & {standalone?:boolean}).standalone));
    setInstalled(standalone);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const capture=(event:Event)=>{event.preventDefault();setInstallPrompt(event as typeof installPrompt);};
    window.addEventListener("beforeinstallprompt",capture);
    const installed=()=>{setInstalled(true);setInstallPrompt(undefined)};window.addEventListener("appinstalled",installed);
    return ()=>{window.removeEventListener("beforeinstallprompt",capture);window.removeEventListener("appinstalled",installed)};
  },[]);
  async function install(){
    if(installPrompt){await installPrompt.prompt();const result=await installPrompt.userChoice;if(result.outcome==="accepted")setInstallPrompt(undefined);}
  }
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <Button type="button" size="icon" variant="outline" aria-label={onSignOut ? "Menu do perfil" : "Alterar aparência"} className="rounded-full text-icon">
          {onSignOut ? avatar||<UserRound aria-hidden /> : <>
            <Sun className="dark:hidden" aria-hidden />
            <Moon className="hidden dark:block" aria-hidden />
          </>}
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={8} className="floating-content z-popover min-w-48 rounded-popover border border-border bg-popover p-1 text-popover-foreground shadow-popover">
          {email && <><Menu.Label className="max-w-60 truncate px-3 py-2 text-label font-medium">{email}</Menu.Label>
            <Menu.Separator className="my-1 h-px bg-divider" /></>}
          <Menu.Label className="px-3 py-2 text-caption text-muted-foreground">Aparência</Menu.Label>
          <Menu.RadioGroup value={theme ?? "system"} onValueChange={setTheme}>
            {choices.map(({ value, label, Icon }) => (
              <Menu.RadioItem key={value} value={value} className="flex min-h-10 cursor-default items-center gap-2 rounded-control px-3 text-body outline-none data-[highlighted]:bg-primary-subtle data-[highlighted]:text-primary-ink">
                <Icon className="size-4" aria-hidden />
                <span className="flex-1">{label}</span>
                {value === "system" && theme === "system" && <span className="text-caption text-muted-foreground">{resolvedTheme === "dark" ? "Escuro" : "Claro"}</span>}
                <Menu.ItemIndicator><Check className="size-4" aria-hidden /></Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
          {!installed&&installPrompt&&<><Menu.Separator className="my-1 h-px bg-divider" /><Menu.Item onSelect={()=>void install()} className="flex min-h-10 cursor-default items-center gap-2 rounded-control px-3 text-body outline-none data-[highlighted]:bg-primary-subtle"><Download className="size-4" aria-hidden /> Instalar Prumo</Menu.Item></>}
          {!installed&&!installPrompt&&ios&&<Menu.Item disabled className="max-w-64 whitespace-normal px-3 py-2 text-caption text-muted-foreground">Para instalar: toque em Compartilhar e escolha “Adicionar à Tela de Início”.</Menu.Item>}
          {onSignOut&&<><Menu.Separator className="my-1 h-px bg-divider"/><Menu.Item onSelect={()=>router.push("/settings?"+location.search.slice(1))} className="flex min-h-10 cursor-default items-center gap-2 rounded-control px-3 text-body outline-none data-[highlighted]:bg-primary-subtle"><Settings className="size-4" aria-hidden/>Configurações</Menu.Item></>}
          {onSignOut && <><Menu.Separator className="my-1 h-px bg-divider" />
            <Menu.Item onSelect={onSignOut} className="flex min-h-10 cursor-default items-center gap-2 rounded-control px-3 text-body text-expense outline-none data-[highlighted]:bg-expense-mark/10">
              <LogOut className="size-4" aria-hidden /> Sair
            </Menu.Item></>}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
