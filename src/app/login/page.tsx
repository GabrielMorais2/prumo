"use client";
import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppearanceMenu } from "@/components/AppearanceMenu";
import { BrandMark } from "@/components/AppChrome";
import { LoadingSkeleton, Notice } from "@/components/ui/feedback";
import { appName } from "@/lib/appearance";

export default function Login() {
  return <Suspense fallback={<main className="mx-auto max-w-lg p-6"><LoadingSkeleton /></main>}><LoginForm /></Suspense>;
}

function LoginForm() {
  const router = useRouter();
  const confirmationFailed = useSearchParams().get("confirmacao") === "falhou";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, setPending] = useState(false);
  const [recovery, setRecovery] = useState(()=>typeof window!=="undefined"&&new URLSearchParams(window.location.search).get("recuperar")==="1");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if(recovery){
      if(!email.trim()){setMsg("Informe seu e-mail para receber o link de recuperação.");return;}
      setPending(true);setMsg("");
      const {error}=await supabase.auth.resetPasswordForEmail(email.trim(),{redirectTo:new URL("/auth/callback?next=/reset-password",location.origin).href});
      setMsg(error?"Não foi possível enviar o link. Confira o e-mail e tente novamente.":"Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.");setPending(false);return;
    }

    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const signup = submitter?.getAttribute("value") === "signup";
    if (signup && password.length < 6) {
      setMsg("Use uma senha com pelo menos 6 caracteres.");
      return;
    }

    setMsg("");
    setPending(true);
    const credentials = { email: email.trim(), password };
    try {
      const { data, error } = signup
        ? await supabase.auth.signUp({
            ...credentials,
            options: { emailRedirectTo: new URL("/auth/callback", location.origin).href },
          })
        : await supabase.auth.signInWithPassword(credentials);

      if (error) {
        setMsg(error.code === "email_not_confirmed" ? "Confirme seu e-mail antes de entrar." : "Não foi possível entrar ou criar a conta. Confira os dados e tente novamente.");
      } else if (data.session) {
        router.replace("/");
      } else if (signup) {
        setMsg("Confira sua caixa de entrada e abra o link no mesmo navegador em que fez o cadastro.");
      }
    } catch {
      setMsg("Não foi possível conectar ao Supabase. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-screen-2xl grid-rows-[auto_1fr] bg-background p-4 text-foreground sm:p-8">
      <div className="flex items-center justify-end"><AppearanceMenu /></div>
      <Card className="mx-auto my-8 w-full max-w-sm self-center p-6 sm:p-8">
        <div className="mb-6 space-y-3 border-b border-divider pb-5">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="font-display text-section font-semibold tracking-tight">{appName}</span>
          </div>
          <h1 className="text-page font-semibold tracking-tight">{recovery?"Recuperar senha":"Entre na sua conta"}</h1>
          <p className="text-muted-foreground">Acompanhe seus gastos e planeje os próximos vencimentos.</p>
        </div>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-2">
            <Label htmlFor="login-email" required>E-mail</Label>
            <Input id="login-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-2">
            {!recovery&&<><Label htmlFor="login-password" required>Senha</Label>
            <Input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></>}
          </div>
          {(msg || confirmationFailed) && (
            <Notice tone={confirmationFailed ? "warning" : "info"}>
              {msg || "Não foi possível abrir a sessão pelo link de confirmação. Tente entrar com seu e-mail e senha."}
            </Notice>
          )}
          <div className="space-y-2">
            <Button type="submit" loading={pending} className="w-full">{recovery?"Enviar link": "Entrar"}</Button>
            {!recovery&&<><Button type="submit" value="signup" disabled={pending} variant="outline" className="w-full">Criar conta</Button>
            <Button type="button" variant="link" className="w-full" onClick={()=>{setRecovery(true);setMsg("")}}>Esqueci minha senha</Button></>}
            {recovery&&<Button type="button" variant="link" className="w-full" onClick={()=>{setRecovery(false);setMsg("")}}>Voltar para entrar</Button>}
          </div>
        </form>
      </Card>
    </main>
  );
}
