"use client";
import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function Login() {
  return <Suspense><LoginForm /></Suspense>;
}

function LoginForm() {
  const router = useRouter();
  const confirmationFailed = useSearchParams().get("confirmacao") === "falhou";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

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
        setMsg(error.code === "email_not_confirmed" ? "Confirme seu e-mail antes de entrar." : error.message);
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
    <main className="grid min-h-screen place-items-center bg-background p-4 text-foreground">
      <Card className="w-full max-w-sm rounded-2xl border-border p-6 shadow-lg">
        <form className="space-y-4" onSubmit={submit}>
          <h1 className="text-xl font-extrabold text-lavender">Minhas Finanças</h1>
          <div className="space-y-2">
            <Label htmlFor="login-email">E-mail</Label>
            <Input id="login-email" className="bg-secondary" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="login-password">Senha</Label>
            <Input id="login-password" className="bg-secondary" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {(msg || confirmationFailed) && (
            <p role="status" className="text-sm text-muted-foreground">
              {msg || "Não foi possível abrir a sessão pelo link de confirmação. Tente entrar com seu e-mail e senha."}
            </p>
          )}
          <div className="space-y-2">
            <Button type="submit" disabled={pending} className="w-full rounded-full">Entrar</Button>
            <Button type="submit" value="signup" disabled={pending} variant="outline" className="w-full rounded-full">Criar conta</Button>
          </div>
        </form>
      </Card>
    </main>
  );
}
