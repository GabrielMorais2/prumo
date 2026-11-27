export function decimalInput(value: string): string | null {
  const normalized = value.trim().replace(",", ".");
  return /^-?\d{1,10}(?:\.\d{1,2})?$/.test(normalized) ? normalized : null;
}

export function cents(value: string | number): bigint {
  const [whole, fraction = ""] = String(value).replace(/^-/, "").split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return String(value).startsWith("-") ? -amount : amount;
}

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatCents(value: bigint): string {
  const whole = value / 100n;
  const magnitude = value < 0n ? -value : value;
  return currency.formatToParts(value < 0n && whole === 0n ? -0 : whole)
    .map((part) => part.type === "fraction" ? String(magnitude % 100n).padStart(2, "0") : part.value)
    .join("");
}
