"use client";

import { useState, type FormEvent } from "react";
import { CategoryIcon, categoryIcons } from "@/components/CategoryIcon";
export { CategoryIcon } from "@/components/CategoryIcon";
import { EntryActions,EntryForm,EntryPicker,FinancialEntryFrame } from "@/components/FinancialEntryForm";
import { Button } from "@/components/ui/button";
import { brandColor } from "@/lib/appearance";
import { Notice } from "@/components/ui/feedback";
import { Card } from "@/components/ui/card";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Category, Kind } from "@/lib/types";

const palette = [
  ["Roxo", "bg-chart-1"], ["Verde-petróleo", "bg-chart-2"], ["Azul", "bg-chart-3"],
  ["Vermelho", "bg-chart-4"], ["Laranja", "bg-chart-5"], ["Violeta", "bg-chart-6"],
  ["Verde", "bg-chart-7"], ["Rosa", "bg-chart-8"], ["Marrom", "bg-chart-9"], ["Azul acinzentado", "bg-chart-10"],
];

export type CategoryWrite = Pick<Category, "name" | "kind" | "color" | "icon" | "parent_id">;

function CategoryDialog({ category, categories, onClose, onSave }: {
  category?: Category;
  categories: Category[];
  onClose: () => void;
  onSave: (values: CategoryWrite) => Promise<void>;
}) {
  const [kind, setKind] = useState<Kind>(category?.kind ?? "expense");
  const [parent, setParent] = useState(category?.parent_id ?? "none");
  const [icon, setIcon] = useState(category?.icon ?? "tag");
  const [color, setColor] = useState(category?.color ?? brandColor);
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
    <FinancialEntryFrame title={category ? "Editar categoria" : "Nova categoria"} description="Organize as categorias dos lançamentos." saving={saving} onClose={onClose}>
      <EntryForm onSubmit={submit}><fieldset className="grid gap-4" disabled={saving}>
        <div className="space-y-2">
          <Label htmlFor="category-name" required>Nome</Label>
          <Input id="category-name" name="name" defaultValue={category?.name} required maxLength={80} disabled={saving} />
        </div>
        <EntryPicker id="category-kind" label="Tipo" value={kind} disabled={saving || hasChildren}
          onChange={(value) => { setKind(value as Kind); setParent("none"); }}
          options={[{ value: "expense", label: "Despesa" }, { value: "income", label: "Receita" }]} />
        <EntryPicker id="category-parent" label="Categoria principal" value={parent} onChange={setParent} disabled={saving || hasChildren}
          options={[{ value: "none", label: "Nenhuma" }, ...parents.map((item) => ({ value: item.id, label: item.name }))]} />
        <EntryPicker id="category-icon" label="Ícone" value={icon} onChange={setIcon} disabled={saving}
          options={Object.entries(categoryIcons).map(([value, item]) => ({ value, label: item.label }))} />
        <div className="space-y-2">
          <Label htmlFor="category-color">Cor</Label>
          <Input id="category-color" name="color" type="color" value={color} onChange={(event) => setColor(event.target.value)} className="w-20" disabled={saving} />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Cores sugeridas">
            {palette.map(([label, swatch]) => (
              <button key={label} type="button" data-entry-change aria-label={label} title={label} disabled={saving}
                className={`size-8 rounded-full border border-border hover:opacity-80 disabled:opacity-50 ${swatch}`}
                onClick={(event) => {
                  const rgb = getComputedStyle(event.currentTarget).backgroundColor.match(/\d+/g)?.slice(0, 3);
                  if (rgb?.length === 3) { setColor("#" + rgb.map((channel) => Number(channel).toString(16).padStart(2, "0")).join("")); }
                }} />
            ))}
          </div>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        </fieldset>
        <EntryActions saving={saving} label="Salvar categoria" />
      </EntryForm>
    </FinancialEntryFrame>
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
      <div tabIndex={-1} id={"categoria-"+category.id} key={category.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2">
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
          <Card key={kind} className="rounded-card border-border p-5">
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
