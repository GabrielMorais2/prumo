"use client";

import { useState, type FormEvent } from "react";
import { Briefcase, Car, CircleDollarSign, HeartPulse, House, ShoppingBag, Tag, Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FinanceSelect } from "@/components/FinanceSelect";
import type { Category, Kind } from "@/lib/types";

const icons = {
  tag: { icon: Tag, label: "Etiqueta" },
  home: { icon: House, label: "Casa" },
  food: { icon: Utensils, label: "Alimentação" },
  car: { icon: Car, label: "Transporte" },
  shopping: { icon: ShoppingBag, label: "Compras" },
  health: { icon: HeartPulse, label: "Saúde" },
  work: { icon: Briefcase, label: "Trabalho" },
  money: { icon: CircleDollarSign, label: "Dinheiro" },
};

export type CategoryWrite = Pick<Category, "name" | "kind" | "color" | "icon" | "parent_id">;

export function CategoryIcon({ category }: { category: Category }) {
  const Icon = icons[category.icon as keyof typeof icons]?.icon ?? Tag;
  return <Icon aria-hidden className="size-4 shrink-0" style={{ color: category.color }} />;
}

function CategoryDialog({ category, categories, onClose, onSave }: {
  category?: Category;
  categories: Category[];
  onClose: () => void;
  onSave: (values: CategoryWrite) => Promise<void>;
}) {
  const [kind, setKind] = useState<Kind>(category?.kind ?? "expense");
  const [parent, setParent] = useState(category?.parent_id ?? "none");
  const [icon, setIcon] = useState(category?.icon ?? "tag");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const hasChildren = categories.some((item) => item.parent_id === category?.id);
  const parents = categories.filter((item) => item.kind === kind && !item.parent_id && item.id !== category?.id && (!item.archived_at || item.id === category?.parent_id));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name")).trim();
    if (!name) {
      setError("Informe o nome da categoria.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave({ name, kind, color: String(fields.get("color")), icon, parent_id: parent === "none" ? null : parent });
    } catch {
      setError("Não foi possível salvar. Categorias em uso precisam manter o tipo e a hierarquia compatíveis.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <DialogContent onEscapeKeyDown={(event) => { if (saving) event.preventDefault(); }} onInteractOutside={(event) => event.preventDefault()}>
      <DialogTitle className="font-semibold">{category ? "Editar categoria" : "Nova categoria"}</DialogTitle>
      <DialogDescription className="sr-only">Personalize uma categoria ou subcategoria.</DialogDescription>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="category-name">Nome</Label>
          <Input id="category-name" name="name" defaultValue={category?.name} required maxLength={80} disabled={saving} />
        </div>
        <FinanceSelect id="category-kind" label="Tipo" value={kind} disabled={saving || hasChildren}
          onChange={(value) => { setKind(value as Kind); setParent("none"); }}
          options={[{ value: "expense", label: "Despesa" }, { value: "income", label: "Receita" }]} />
        <FinanceSelect id="category-parent" label="Categoria principal" value={parent} onChange={setParent} disabled={saving || hasChildren}
          options={[{ value: "none", label: "Nenhuma" }, ...parents.map((item) => ({ value: item.id, label: item.name }))]} />
        <FinanceSelect id="category-icon" label="Ícone" value={icon} onChange={setIcon} disabled={saving}
          options={Object.entries(icons).map(([value, item]) => ({ value, label: item.label }))} />
        <div className="space-y-2">
          <Label htmlFor="category-color">Cor</Label>
          <Input id="category-color" name="color" type="color" defaultValue={category?.color ?? "#a78bfa"} className="w-20" disabled={saving} />
        </div>
        {error && <p role="alert" className="text-sm text-expense">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
        </div>
      </form>
    </DialogContent>
  );
}

export default function CategoryManager({ categories, save, archive }: {
  categories: Category[];
  save: (values: CategoryWrite, id?: string) => Promise<void>;
  archive: (category: Category) => Promise<void>;
}) {
  const [editing, setEditing] = useState<Category>();
  const [open, setOpen] = useState(false);

  function row(category: Category, parentArchived = false) {
    return (
      <div key={category.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2">
        <span className={`flex min-w-0 items-center gap-2 ${category.parent_id ? "pl-5" : ""}`}>
          <CategoryIcon category={category} />
          <span className="break-words">{category.name}</span>
          {(category.archived_at || parentArchived) && <span className="text-xs text-muted-foreground">Arquivada</span>}
        </span>
        <span className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => { setEditing(category); setOpen(true); }}>Editar</Button>
          <Button variant="ghost" size="sm" onClick={() => archive(category)}>{category.archived_at ? "Restaurar" : "Arquivar"}</Button>
        </span>
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button onClick={() => setEditing(undefined)}>Nova categoria</Button></DialogTrigger>
        {open && (
          <CategoryDialog category={editing} categories={categories} onClose={() => setOpen(false)}
            onSave={async (values) => { await save(values, editing?.id); setOpen(false); }} />
        )}
      </Dialog>
      <div className="grid gap-4 xl:grid-cols-2">
        {(["expense", "income"] as const).map((kind) => (
          <Card key={kind} className="rounded-2xl border-border p-5">
            <h2 className="mb-3 font-semibold">{kind === "expense" ? "Despesas" : "Receitas"}</h2>
            {categories.filter((category) => category.kind === kind && !category.parent_id).map((root) => (
              <div key={root.id}>
                {row(root)}
                {categories.filter((category) => category.parent_id === root.id).map((child) => row(child, Boolean(root.archived_at)))}
              </div>
            ))}
          </Card>
        ))}
      </div>
    </section>
  );
}
