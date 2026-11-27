import { redirect } from "next/navigation";
import { occurrenceUrl } from "@/lib/recurrences";

export default async function OldRecurrences({ searchParams }: { searchParams: Promise<{ocorrencia?: string}> }) {
  const { ocorrencia } = await searchParams;
  redirect(typeof ocorrencia === "string" ? occurrenceUrl(ocorrencia) : "/?aba=transactions&visao=recurring");
}
