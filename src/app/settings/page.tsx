"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { supabase } from "@/lib/supabase";
import { readFavorites } from "@/lib/favorites";
import {
  defaults,
  personal,
  groups,
  sections,
  zones,
  initials,
  toggle,
  type Template,
  type Rule,
} from "@/lib/personal";
import { bankMethods } from "@/lib/types";
import { decimalInput, cents, formatCents } from "@/lib/money";
import { AppearanceMenu } from "@/components/AppearanceMenu";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/feedback";
import { useConfirmation } from "@/components/ui/confirm-dialog";
type Option = { id: string; name: string; kind?: string; parent_id?: string | null };
const methods = Object.entries(bankMethods).map(([id, name]) => ({ id, name }));
function Select({
  label,
  items,
  value,
  set,
  required = false,
}: {
  label: string;
  items: Option[];
  value: string | null;
  set: (v: string | null) => void;
  required?: boolean;
}) {
  return (
    <label>
      {label}
      <select required={required} value={value ?? ""} onChange={(e) => set(e.target.value || null)}>
        <option value="">Selecione</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {items.find((p) => p.id === i.parent_id)?.name && items.find((p) => p.id === i.parent_id)?.name + " / "}
            {i.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export default function Settings() {
  const router = useRouter(),
    confirm = useConfirmation(),
    { theme, setTheme } = useTheme();
  const [profile, setProfile] = useState({ name: "", email: "", since: "" }),
    [p, set] = useState(defaults),
    [ready, load] = useState(false);
  const [accounts, setAccounts] = useState<Option[]>([]),
    [cards, setCards] = useState<Option[]>([]),
    [cats, setCategories] = useState<Option[]>([]);
  const [legacy, setLegacy] = useState<Template[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]),
    [rules, setRules] = useState<Rule[]>([]),
    [draft, setDraft] = useState<Template>(),
    [rule, setRule] = useState<Rule>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [back, backTo] = useState("/");
  const [device, deviceSet] = useState("");
  useEffect(() => {
    let live = true;
    backTo("/" + location.search);
    deviceSet(
      matchMedia("(display-mode: standalone)").matches
        ? "Instalado"
        : /android/i.test(navigator.userAgent)
          ? "Android · Abra o menu do navegador e toque em Instalar aplicativo, se disponível."
          : /iphone|ipad/i.test(navigator.userAgent)
            ? "iOS · Compartilhar → Adicionar à Tela de Início."
            : "A opção de instalação aparece no menu de aparência quando disponível.",
    );
    void (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return router.replace("/login");
      const [a, c, k, data] = await Promise.all([
        supabase.from("accounts").select("id,name").is("archived_at", null).neq("type", "investment"),
        supabase.from("credit_cards").select("id,name").is("archived_at", null),
        supabase.from("categories").select("id,name,kind,parent_id").is("archived_at", null),
        personal(),
      ]);
      if (!live) return;
      if (a.error || c.error || k.error) throw Error();
      const local = readFavorites(user.email ?? "").filter(
        (t) => !data.templates.some((x) => x.id === t.id) && t.kind !== "transfer",
      );
      setLegacy(
        local.map((t, rank) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          kind: t.kind as Template["kind"],
          amount: t.amount ? decimalInput(t.amount) : null,
          account_id: a.data.find((v) => v.id === t.accountId)?.id ?? null,
          category_id: k.data.find((v) => v.id === t.categoryId)?.id ?? null,
          card_id: c.data.find((v) => v.id === t.cardId)?.id ?? null,
          method: t.paymentMethod ?? null,
          rank: rank + data.templates.length,
          icon: null,
          color: null,
        })),
      );
      setAccounts(a.data);
      setCards(c.data);
      setCategories(k.data);
      set(data.preferences);
      setTemplates(data.templates);
      setRules(data.rules);
      setProfile({
        email: user.email ?? "",
        name: String(user.user_metadata.display_name ?? user.user_metadata.full_name ?? ""),
        since: user.created_at.slice(0, 10).split("-").reverse().join("/"),
      });
      load(true);
    })().catch(() => setError("Falha ao carregar configurações. Verifique a conexão e as migrations."));
    return () => {
      live = false;
    };
  }, [router]);
  async function run(task: () => Promise<void>, message = "Alterações salvas.") {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
      setNotice(message);
    } catch {
      setError("Não foi possível salvar. Confira os dados e sua sessão.");
    } finally {
      setBusy(false);
    }
  }
  async function sync(table: string, rows: object | object[], remove?: string) {
    const { error } = await (remove
      ? supabase.from(table).delete().eq("id", remove)
      : supabase.from(table).upsert(rows));
    if (error) throw error;
    const data = await personal();
    setTemplates(data.templates);
    setRules(data.rules);
  }
  function auth(e: FormEvent<HTMLFormElement>, password = false) {
    e.preventDefault();
    const form = e.currentTarget,
      fields = new FormData(form),
      email = String(fields.get("email")).trim(),
      name = String(fields.get("name")).trim();
    if (password && fields.get("password") !== fields.get("repeat")) return setError("As senhas precisam coincidir.");
    void run(
      async () => {
        const { error } = await supabase.auth.updateUser(
          password
            ? { password: String(fields.get("password")) }
            : { data: { display_name: name }, ...(email !== profile.email ? { email } : {}) },
          { emailRedirectTo: location.origin + "/auth/callback" },
        );
        if (error) throw error;
        if (password) form.reset();
        else setProfile({ ...profile, name });
      },
      password
        ? "Senha alterada."
        : email !== profile.email
          ? "Confira os e-mails de confirmação da alteração."
          : "Perfil atualizado.",
    );
  }
  const save = <Button loading={busy}>Salvar</Button>;
  return (
    <main className="settings mx-auto max-w-3xl space-y-4 px-4 py-6 pb-24">
      <Link href={back}>← Voltar ao Prumo</Link>
      <header className="flex justify-between">
        <h1>Configurações</h1>
        <AppearanceMenu email={profile.email} />
      </header>
      {(error || notice) && (
        <div className="sticky top-2 z-sticky bg-surface" role="status">
          <Notice tone={error ? "error" : "success"}>{error || notice}</Notice>
        </div>
      )}
      {!ready ? (
        !error && "Carregando…"
      ) : (
        <>
          <Card>
            <details open>
              <summary>Minha conta · {p.avatar || initials(profile.name || profile.email)}</summary>
              <form onSubmit={(e) => auth(e)}>
                <label>
                  Nome de exibição
                  <input name="name" required maxLength={80} defaultValue={profile.name} />
                </label>
                <label>
                  E-mail
                  <input type="email" required name="email" defaultValue={profile.email} />
                </label>
                <p>Conta criada em {profile.since}</p>
                {save}
              </form>
            </details>
          </Card>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const { error } = await supabase.from("prumo_preferences").upsert(p);
                if (error) throw error;
                document.documentElement.classList.toggle("privacy-mode", p.privacy);
              });
            }}
          >
            <Card>
              <details open>
                <summary>Aparência e privacidade</summary>
                <label>
                  Tema
                  <select value={theme} onChange={(e) => setTheme(e.target.value)}>
                    <option value="system">Automático</option>
                    <option value="light">Claro</option>
                    <option value="dark">Escuro</option>
                  </select>
                </label>
                <label>
                  Avatar
                  <select value={p.avatar ?? ""} onChange={(e) => set({ ...p, avatar: e.target.value || null })}>
                    <option value="">Usar iniciais</option>
                    {Array.from("🌱🌊🌙🐱🐶").map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <input type="checkbox" checked={p.privacy} onChange={() => set({ ...p, privacy: !p.privacy })} />{" "}
                  Ocultar valores financeiros
                </label>
              </details>
            </Card>
            <Card>
              <details>
                <summary>Preferências financeiras</summary>
                <p>Português brasileiro · BRL</p>
                <Select
                  label="Conta de despesas"
                  items={accounts}
                  value={p.expense}
                  set={(expense) => set({ ...p, expense })}
                />
                <Select
                  label="Conta de receitas"
                  items={accounts}
                  value={p.income}
                  set={(income) => set({ ...p, income })}
                />
                <Select label="Cartão padrão" items={cards} value={p.card} set={(card) => set({ ...p, card })} />
                <Select
                  label="Forma de pagamento"
                  items={[...methods, { id: "credit", name: "Crédito" }]}
                  value={p.method}
                  set={(method) => set({ ...p, method })}
                />
                <label>
                  Fuso horário
                  <select value={p.zone} onChange={(e) => set({ ...p, zone: e.target.value })}>
                    {zones.map((z) => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                </label>
              </details>
            </Card>
            <Card>
              <details>
                <summary>Visão geral</summary>
                {Object.entries(sections).map(([id, label]) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={!p.hidden.includes(id)}
                      onChange={() => set({ ...p, hidden: toggle(p.hidden, id) })}
                    />{" "}
                    {label}
                  </label>
                ))}
                <Button type="button" variant="outline" onClick={() => set({ ...p, hidden: [] })}>
                  Restaurar padrão
                </Button>
              </details>
            </Card>
            <Card>
              <details>
                <summary>Notificações</summary>
                {Object.entries(groups).map(([id, label]) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={!p.muted.includes(id)}
                      onChange={() => set({ ...p, muted: toggle(p.muted, id) })}
                    />{" "}
                    {label}
                  </label>
                ))}
                <label>
                  Dias de antecedência
                  <input
                    required
                    type="number"
                    min="0"
                    max="30"
                    value={p.days}
                    onChange={(e) => set({ ...p, days: Number(e.target.value) })}
                  />
                </label>
              </details>
            </Card>
            <Button loading={busy}>Salvar preferências</Button>
          </form>
          <Card>
            <details>
              <summary>Lançamentos favoritos</summary>
              {legacy.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() =>
                    run(async () => {
                      await sync("prumo_templates", legacy);
                      setLegacy([]);
                    })
                  }
                >
                  Importar favoritos deste navegador ({legacy.length})
                </Button>
              )}
              {!templates.length && <p>Crie um modelo para agilizar seus lançamentos.</p>}
              {templates.map((t, i) => (
                <div className="flex flex-wrap items-center gap-2" key={t.id}>
                  <span className="mr-auto">
                    {t.icon} {t.name} {t.amount && formatCents(cents(t.amount))}
                  </span>
                  {i > 0 && (
                    <Button
                      variant="ghost"
                      aria-label={"Mover para cima " + t.name}
                      onClick={() =>
                        run(async () => {
                          const next = templates.slice();
                          next.splice(i, 1);
                          next.splice(i - 1, 0, t);
                          await sync(
                            "prumo_templates",
                            next.map((item, rank) => ({ ...item, rank })),
                          );
                        })
                      }
                    >
                      ↑
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => setDraft(t)}>
                    Editar
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      if (
                        await confirm({
                          title: "Excluir modelo?",
                          description: t.name,
                          label: "Excluir",
                          destructive: true,
                        })
                      )
                        void run(async () => {
                          await sync("prumo_templates", {}, t.id);
                          setDraft(undefined);
                        });
                    }}
                  >
                    Excluir
                  </Button>
                </div>
              ))}
              {!draft ? (
                <Button
                  onClick={() =>
                    setDraft({
                      id: crypto.randomUUID(),
                      name: "",
                      description: "",
                      kind: "expense",
                      amount: null,
                      category_id: null,
                      account_id: null,
                      card_id: null,
                      method: null,
                      rank: templates.length,
                      icon: null,
                      color: null,
                    })
                  }
                >
                  Novo favorito
                </Button>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const amount = draft.amount ? decimalInput(draft.amount) : null;
                    if (draft.amount && (!amount || cents(amount) <= 0n)) return setError("Informe um valor positivo.");
                    void run(async () => {
                      await sync("prumo_templates", { ...draft, amount });
                      setDraft(undefined);
                    });
                  }}
                >
                  <label>
                    Nome
                    <input
                      required
                      maxLength={60}
                      value={draft.name}
                      onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    />
                  </label>
                  <label>
                    Descrição
                    <input
                      required
                      maxLength={160}
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    />
                  </label>
                  <label>
                    Tipo
                    <select
                      value={draft.kind}
                      onChange={(e) =>
                        setDraft({ ...draft, kind: e.target.value as Template["kind"], category_id: null, card_id: null })
                      }
                    >
                      <option value="expense">Despesa</option>
                      <option value="income">Receita</option>
                    </select>
                  </label>
                  <Select
                    label="Categoria ou subcategoria"
                    items={cats.filter((c) => c.kind === draft.kind)}
                    value={draft.category_id}
                    set={(category_id) => setDraft({ ...draft, category_id })}
                  />
                  <Select
                    label="Conta"
                    items={accounts}
                    value={draft.account_id}
                    set={(account_id) => setDraft({ ...draft, account_id, card_id: null })}
                  />
                  {draft.kind === "expense" && (
                    <Select
                      label="Cartão"
                      items={cards}
                      value={draft.card_id}
                      set={(card_id) => setDraft({ ...draft, card_id, account_id: null, method: null })}
                    />
                  )}
                  {!draft.card_id && (
                    <Select
                      label="Pagamento"
                      items={methods}
                      value={draft.method}
                      set={(method) => setDraft({ ...draft, method })}
                    />
                  )}
                  <label>
                    Valor opcional
                    <input
                      inputMode="decimal"
                      value={draft.amount ?? ""}
                      onChange={(e) => setDraft({ ...draft, amount: e.target.value || null })}
                    />
                  </label>
                  <label>
                    Ícone
                    <input
                      maxLength={4}
                      value={draft.icon ?? ""}
                      onChange={(e) => setDraft({ ...draft, icon: e.target.value })}
                    />
                  </label>
                  <label>
                    Cor
                    <input
                      type="color"
                      value={draft.color ?? "#7c4dff"}
                      onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                    />
                  </label>
                  {save}
                  <Button type="button" variant="ghost" onClick={() => setDraft(undefined)}>
                    Cancelar
                  </Button>
                </form>
              )}
            </details>
          </Card>
          <Card>
            <details>
              <summary>Regras de categoria</summary>
              {rules.map((r) => (
                <div key={r.id} className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setRule(r)}>
                    {r.keyword} · {cats.find((c) => c.id === r.category_id)?.name} {r.active ? "" : "(pausada)"}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      run(async () => {
                        await sync("prumo_rules", {}, r.id);
                        setRule(undefined);
                      })
                    }
                  >
                    Excluir
                  </Button>
                </div>
              ))}
              {!rule ? (
                <Button
                  onClick={() =>
                    setRule({
                      id: crypto.randomUUID(),
                      keyword: "",
                      category_id: "",
                      exact: false,
                      priority: 0,
                      active: true,
                    })
                  }
                >
                  Nova regra
                </Button>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      await sync("prumo_rules", rule);
                      setRule(undefined);
                    });
                  }}
                >
                  <label>
                    Palavra ou descrição
                    <input
                      minLength={2}
                      required
                      value={rule.keyword}
                      onChange={(e) => setRule({ ...rule, keyword: e.target.value })}
                    />
                  </label>
                  <Select
                    required
                    label="Categoria"
                    items={cats}
                    value={rule.category_id}
                    set={(id) => setRule({ ...rule, category_id: id ?? "" })}
                  />
                  <label>
                    Prioridade
                    <input
                      type="number"
                      value={rule.priority}
                      onChange={(e) => setRule({ ...rule, priority: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    <input type="checkbox" checked={rule.exact} onChange={() => setRule({ ...rule, exact: !rule.exact })} />{" "}
                    Exigir descrição inteira
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={rule.active}
                      onChange={() => setRule({ ...rule, active: !rule.active })}
                    />{" "}
                    Ativa
                  </label>
                  {save}
                </form>
              )}
            </details>
          </Card>
          <Card>
            <details>
              <summary>Segurança</summary>
              <form onSubmit={(e) => auth(e, true)}>
                {["password", "repeat"].map((key) => (
                  <label key={key}>
                    {key === "password" ? "Nova senha" : "Repita a senha"}
                    <input type="password" autoComplete="new-password" minLength={8} name={key} required />
                  </label>
                ))}
                <Button loading={busy}>Alterar senha</Button>
              </form>
            </details>
          </Card>
          <Card>
            <details>
              <summary>Instalação do aplicativo</summary>
              <p>{device}</p>
              <p>Reabra o aplicativo após fechar as abas para receber atualizações disponíveis.</p>
            </details>
          </Card>
          <Card>
            <details>
              <summary>Sobre o Prumo</summary>
              <p>Gerenciador financeiro pessoal. Seus dados ficam no Supabase e exigem conexão e sessão ativa.</p>
              {process.env.NEXT_PUBLIC_BUILD_ID && <p>Versão {process.env.NEXT_PUBLIC_BUILD_ID}</p>}
            </details>
          </Card>
        </>
      )}
    </main>
  );
}
