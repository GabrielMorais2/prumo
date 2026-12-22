import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import fs from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright-core");
let failures = 0;
(async () => {
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3187"],
    { windowsHide: true },
  );
  try {
    await new Promise((resolve, reject) => {
      server.once("exit", () => reject(Error("Servidor indisponível")));
      server.stdout.on("data", (chunk) => {
        if (chunk.toString().includes("Ready")) resolve();
      });
      setTimeout(resolve, 3000).unref();
    });
    const browser = await chromium.launch({ channel: "msedge", headless: true });
    try {
      const p = await browser.newPage({ serviceWorkers: "block", viewport: { width: 375, height: 812 } });
      p.setDefaultTimeout(4000);
      const root = "http://127.0.0.1:3187",
        user = {
          id: "00000000-0000-4000-8000-000000000001",
          email: "teste@example.com",
          user_metadata: { display_name: "Ana Teste" },
          created_at: "2026-01-02",
        };
      let tab = "login";
      p.on("pageerror", (e) => (failures++, console.log(tab, e.message.slice(0, 140))));
      await p.route("**/*", (r) => {
        const u = new URL(r.request().url());
        if (u.origin === root) {
          if (u.pathname === "/settings" && r.request().isNavigationRequest())
            return r.fulfill({ path: ".next/server/app/settings.html", contentType: "text/html" });
          return r.continue();
        }
        const name = u.pathname.split("/").pop(),
          json =
            {
              token: {
                user,
                access_token: "local-session",
                refresh_token: "mock",
                expires_in: 3600,
                token_type: "bearer",
              },
              user,
              credit_cards: [
                {
                  id: "3",
                  name: "Cartão de teste",
                  credit_limit: "15000",
                  closing_day: 28,
                  due_day: 30,
                  color: "#7c4dff",
                },
              ],
              credit_card_totals: [{ card_id: "3", used: "100", available: "14900", net_credit: "0" }],
              credit_invoice_activity: [{ invoice_id: "4", item_count: 1, projected: "0" }],
              credit_invoice_statements: [
                {
                  id: "4",
                  card_id: "3",
                  cycle_month: "2026-12-01",
                  closes_on: "2026-12-28",
                  due_on: "2026-12-30",
                  remaining: "100",
                  purchases: "100",
                  status: "open",
                  payments: "0",
                  refunds: "0",
                  applied_credit: "0",
                  carry_credit: "0",
                },
              ],
              credit_purchases: [
                { id: "5", invoice_id: "4", description: "Assinatura", purchased_on: "2026-12-20", amount: "100" },
              ],
              finance_report: { months: [], ranks: [] },
              finance_report_commitments: { next: [], months: [] },
              finance_recognized_obligations: { card_debt: "0", card_credit: "0", other_debt: "0" },
              budget_month: { limits: [], income_actual: "0", income_forecast: "0", spending: [] },
              financial_entries: [
                {
                  id: "1",
                  date: "2026-12-22",
                  due_date: "2026-12-22",
                  amount: "12345678.90",
                  description: "Mercado",
                  kind: "expense",
                  status: "pending",
                  entry_source: "core",
                  notes: "",
                },
              ],
              accounts: [
                {
                  id: "2",
                  name: "Minha conta",
                  type: "checking",
                  initial_balance: "0",
                  include_available: true,
                  include_net_worth: true,
                },
              ],
              finance_balances: [{ account_id: "2", accumulated: "12345678.90", forecast: "0", period_movement: "0" }],
            }[name] ?? [];
        return r.fulfill({ json });
      });
      fs.mkdirSync("artifacts", { recursive: true });
      async function inspect() {
        await p.waitForTimeout(240);
        console.log(
          tab,
          await p
            .locator("body")
            .innerText()
            .then((t) => t.slice(0, 45).replaceAll("\n", " ")),
        );
        for (const theme of ["light", "dark"]) {
          await p.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
          for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
            await p.setViewportSize({ width, height: 812 });
            await p.waitForTimeout(40);
            const diff = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
            if (diff > 0) failures++;
            if (diff > 0) console.log("overflow", tab, width, diff);
            if (
              !["login", "settings"].includes(tab) &&
              (await p.locator(".app-shell > aside:visible,nav[aria-label='Navegação principal']:visible").count()) !==
                1
            )
              throw Error("Navegação " + tab + width);
            if ((width === 375 && theme === "light") || (width === 1440 && theme === "dark"))
              await p.screenshot({ path: "artifacts/" + tab + "-" + width + ".png" });
          }
        }
      }
      await p.clock.setFixedTime(new Date("2026-12-22T15:00:00Z"));
      await p.goto(root + "/login");
      await inspect();
      await p.locator("[type=email]").fill(user.email);
      await p.locator("[type=password]").fill("local-test");
      await p.getByRole("button", { name: "Entrar", exact: true }).click();
      await p.waitForURL(root + "/");
      for (tab of [
        "overview",
        "transactions",
        "accounts",
        "cards",
        "investments",
        "goals",
        "budgets",
        "reports",
        "categories",
        "settings",
      ]) {
        if (tab !== "overview") await p.goto(root + (tab === "settings" ? "/settings" : "/?aba=" + tab));
        await inspect();
        if (tab === "overview") {
          await p.getByRole("button", { name: "Ocultar valores" }).click();
          await p.getByRole("button", { name: "Mostrar valores" }).waitFor();
          if ((await p.locator("body").innerText()).includes("12.345.678")) throw Error("Valor visível");
          await p.getByRole("button", { name: "Mostrar valores" }).click();
          await p.getByRole("button", { name: "Ocultar valores" }).waitFor();
        }
        if (tab === "transactions") {
          await p.getByRole("checkbox", { name: "Selecionar Mercado" }).check();
          await p.getByText("Revisar pendentes").click();
          tab = "review";
          await inspect();
          await p.keyboard.press("Escape");
          await p.waitForTimeout(250);
          for (const [label, selector] of [
            ["entry", "Novo lançamento"],
            ["search", "Buscar (Ctrl"],
            ["alerts", "Notificações"],
          ]) {
            await p.getByRole("button", { name: selector }).first().click();
            tab = label;
            await inspect();
            await p.keyboard.press("Escape");
            await p.waitForTimeout(300);
          }
        }
      }
      if (failures) throw Error(failures + " falhas visuais");
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
})().catch((e) => {
  console.log(e.message.slice(0, 420));
  process.exitCode = 1;
});
