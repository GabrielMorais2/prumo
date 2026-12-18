import { Briefcase, Car, CircleDollarSign, HeartPulse, House, ShoppingBag, Tag, Utensils } from "lucide-react";
import type { Category } from "@/lib/types";

export const categoryIcons = {
  tag: { icon: Tag, label: "Etiqueta" },
  home: { icon: House, label: "Casa" },
  food: { icon: Utensils, label: "Alimentação" },
  car: { icon: Car, label: "Transporte" },
  shopping: { icon: ShoppingBag, label: "Compras" },
  health: { icon: HeartPulse, label: "Saúde" },
  work: { icon: Briefcase, label: "Trabalho" },
  money: { icon: CircleDollarSign, label: "Dinheiro" },
};

export function CategoryIcon({ category }: { category: Category }) {
  const Icon = categoryIcons[category.icon as keyof typeof categoryIcons]?.icon ?? Tag;
  return <Icon aria-hidden className="size-4 shrink-0" style={{ color: category.color }} />;
}
