export function decimalInput(value: string): string | null {
  const trimmed = value.trim().replace(/^R\$\s*/, "");
  const groupedBrazilian = /^-?\d{1,3}(?:\.\d{3})+[,]\d{1,2}$/;
  const normalized = (groupedBrazilian.test(trimmed) ? trimmed.replaceAll(".", "") : trimmed).replace(",", ".");
  return /^-?\d{1,10}(?:\.\d{1,2})?$/.test(normalized) ? normalized : null;
}

export function cents(value: string | number): bigint {
  const [whole, fraction = ""] = String(value).replace(/^-/, "").split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return String(value).startsWith("-") ? -amount : amount;
}

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatCents(value: bigint): string {
  if(typeof document!=="undefined"&&document.documentElement.classList.contains("privacy-mode"))return "••••";
  return currencyText(value);
}
function currencyText(value:bigint){
  const whole = value / 100n;
  const magnitude = value < 0n ? -value : value;
  return currency.formatToParts(value < 0n && whole === 0n ? -0 : whole)
    .map((part) => part.type === "fraction" ? String(magnitude % 100n).padStart(2, "0") : part.value)
    .join("");
}

/** Format a valid value after editing, leaving invalid text available for validation. */
export function formatMoneyInput(value: string): string {
  const normalized = decimalInput(value);
  return normalized === null ? value : currencyText(cents(normalized)).replace(/^R\$\s*/, "");
}
