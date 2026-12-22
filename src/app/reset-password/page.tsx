"use client";
import { Suspense, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingSkeleton, Notice } from "@/components/ui/feedback";
import { AppearanceMenu } from "@/components/AppearanceMenu";
import { BrandMark } from "@/components/AppChrome";

export default function ResetPasswordPage(){return <Suspense fallback={<LoadingSkeleton/>}><ResetPasswordForm/></Suspense>}
function ResetPasswordForm(){
  const router=useRouter();const [password,setPassword]=useState("");const [message,setMessage]=useState("");const [busy,setBusy]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(password.length<8){setMessage("Use pelo menos 8 caracteres.");return;}setBusy(true);const {error}=await supabase.auth.updateUser({password});setMessage(error?"O link expirou ou não é válido. Solicite outro na tela de entrada.":"Senha atualizada.");setBusy(false);if(!error)setTimeout(()=>router.replace("/"),800);}
  return <main className="mx-auto grid min-h-dvh w-full max-w-screen-2xl grid-rows-[auto_1fr] bg-background p-4 text-foreground sm:p-8"><div className="flex justify-end"><AppearanceMenu/></div><Card className="mx-auto my-8 w-full max-w-sm self-center space-y-5 p-6"><div className="flex items-center gap-3"><BrandMark/><strong className="font-display text-section">Prumo</strong></div><div><h1>Redefinir senha</h1><p className="mt-2 text-sm text-muted-foreground">Escolha uma nova senha para sua conta.</p></div><form onSubmit={submit} className="space-y-4"><div className="space-y-2"><Label htmlFor="new-password" required>Nova senha</Label><Input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e)=>setPassword(e.target.value)}/></div>{message&&<Notice tone={message==="Senha atualizada."?"success":"error"}>{message}</Notice>}<Button className="w-full" loading={busy}>Salvar senha</Button></form></Card></main>
}
