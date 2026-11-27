import { redirect } from "next/navigation";
import { planUrl } from "@/lib/installments";

export default async function OldInstallments({ searchParams }: { searchParams: Promise<{compra?: string}> }) {
  const { compra } = await searchParams;
  redirect(typeof compra === "string" ? planUrl(compra) : "/?aba=transactions&visao=installments");
}
