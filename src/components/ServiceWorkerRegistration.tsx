"use client";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ServiceWorkerRegistration() {
  const [update,setUpdate]=useState<ServiceWorker>();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV === "development") {
      // Turbopack reuses chunk URLs across edits. Retire the previous Prumo worker.
      void navigator.serviceWorker.getRegistration("/").then(async (registration) => {
        if (registration?.active?.scriptURL !== new URL("/sw.js", location.origin).href) return;
        await registration.unregister();
        await caches.delete("prumo-static-v1");
      }).catch(() => undefined);
      return;
    }
    let active = true;
    void navigator.serviceWorker.register("/sw.js").then((registration) => {
      if (!active) return;
      if (registration.waiting && navigator.serviceWorker.controller) setUpdate(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) setUpdate(worker);
        });
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  async function applyUpdate(){
    if(!update)return;
    const changed=new Promise<void>((resolve)=>navigator.serviceWorker.addEventListener("controllerchange",()=>resolve(),{once:true}));
    update.postMessage("SKIP_WAITING");
    await changed;
    window.location.reload();
  }
  return update?<div role="status" className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-dialog mx-auto flex max-w-md items-center justify-between gap-3 rounded-card border border-border bg-surface p-3 shadow-dialog lg:bottom-4">
    <span className="text-sm">Uma nova versão do Prumo está pronta.</span><Button size="sm" onClick={()=>void applyUpdate()}><RefreshCw aria-hidden /> Atualizar</Button>
  </div>:null;
}
