import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { cents, decimalInput, formatCents, formatMoneyInput } from "../src/lib/money.ts";

const owner = "10000000-0000-0000-0000-000000000001";
const other = "10000000-0000-0000-0000-000000000002";
const schema = await readFile(new URL("../supabase/schema.sql", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/202611260001_financial_core.sql", import.meta.url), "utf8");
const db = new PGlite();
let source;
let destination;
let foreignAccount;
let category;
let foreignCategory;
let transfer;

const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
async function authenticate(user) {
  await db.exec("reset role; set role authenticated");
  await rows("select set_config('request.jwt.claim.sub', $1, false)", [user]);
}

before(async () => {
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;
  `);
  await db.exec(schema);
  await rows("insert into auth.users values ($1), ($2)", [owner, other]);
  [{ id: source }] = await rows("update accounts set initial_balance=100 where user_id=$1 returning id", [owner]);
  [{ id: foreignAccount }] = await rows("select id from accounts where user_id=$1", [other]);
  [{ id: category }] = await rows("select id from categories where user_id=$1 and name='Moradia'", [owner]);
  [{ id: foreignCategory }] = await rows("select id from categories where user_id=$1 and name='Moradia'", [other]);
  await rows(`
    insert into transactions (user_id, account_id, description, amount, kind, date)
    values ($1, $2, 'Legado', '5.01', 'income', '2026-10-22')
  `, [owner, source]);
  await db.exec(migration);
  await authenticate(owner);
  [{ id: destination }] = await rows("insert into accounts(name, type, initial_balance) values ('Reserva','savings',20) returning id");
});
after(() => db.close());

test("formatação do campo monetário preserva o centavo e deixa entradas inválidas editáveis", () => {
  assert.equal(formatMoneyInput("1234.56"), "1.234,56");
  assert.equal(decimalInput(formatMoneyInput("9999999999.99")), "9999999999.99");
  assert.equal(formatMoneyInput("0"), "0,00");
  assert.equal(formatMoneyInput(""), "");
  assert.equal(formatMoneyInput("1,234"), "1,234");
});

test("valores decimais e formatação preservam os centavos", () => {
  assert.equal(decimalInput(" 12,50 "), "12.50");
  assert.equal(decimalInput("12.345"), null);
  assert.equal(decimalInput("1e3"), null);
  assert.equal(cents("0.10") + cents("0.20"), 30n);
  assert.equal(cents("-0.01"), -1n);
  assert.match(formatCents(-1n), /^-R\$\s0,01$/);
  assert.match(formatCents(1234567890123456789n), /12\.345\.678\.901\.234\.567,89$/);
});

test("migra lançamento legado e calcula competência, saldo efetivo e previsto", async () => {
  assert.deepEqual(await rows("select amount, status, settled_date::text from financial_entries where description='Legado'"),
    [{ amount: "5.01", status: "received", settled_date: "2026-10-22" }]);
  await rows(`
    insert into transactions (account_id, category_id, description, amount, kind, date, status, due_date, settled_date)
    values ($1, $2, 'Pago', 2.10, 'expense', '2026-11-01', 'paid', '2026-11-03', '2026-11-05'),
           ($1, $2, 'Pendente vencido', 0.11, 'expense', '2026-11-06', 'pending', '2026-11-07', null),
           ($1, null, 'Pendente futuro', 4, 'income', '2026-12-01', 'pending', '2026-12-01', null),
           ($1, null, 'Competência anterior', 3, 'income', '2026-10-31', 'received', null, '2026-11-25')
  `, [source, category]);
  const [balance] = await rows("select accumulated, forecast, period_movement from finance_balances('2026-11-15','2026-11-30') where account_id=$1", [source]);
  assert.deepEqual(balance, { accumulated: "102.91", forecast: "105.80", period_movement: "-2.10" });
  assert.equal((await rows("select sum(amount::numeric)::text as total from financial_entries where kind='expense' and date between '2026-11-01' and '2026-11-30'"))[0].total, "2.21");
});

test("transferência mantém o total entre contas e é atômica na criação, alteração e exclusão", async () => {
  const balance = () => rows("select account_id, accumulated, forecast from finance_balances('2026-11-15','2026-11-30')");
  const sum = (items) => items.reduce((total, item) => total + cents(item.accumulated), 0n);
  const original = await balance();
  await assert.rejects(rows("insert into transfers(source_account_id,destination_account_id,amount,date) values ($1,$1,10,'2026-11-10')", [source]), { code: "23514" });
  await assert.rejects(rows("insert into transfers(source_account_id,destination_account_id,amount,date) values ($1,$2,10,'2026-11-10')", [source, foreignAccount]), { code: "23514" });
  assert.deepEqual(await balance(), original);
  [{ id: transfer }] = await rows("insert into transfers(source_account_id,destination_account_id,amount,date) values ($1,$2,10.34,'2026-11-10') returning id", [source, destination]);
  const after = await balance();
  assert.equal(sum(after), sum(original));
  assert.equal(after.find((item) => item.account_id === source).accumulated, "92.57");
  assert.equal(after.find((item) => item.account_id === destination).accumulated, "30.34");
  assert.deepEqual(await rows("select kind, amount from financial_entries where id=$1", [transfer]), [{ kind: "transfer", amount: "10.34" }]);
  await assert.rejects(rows("update transfers set destination_account_id=$2 where id=$1", [transfer, foreignAccount]), { code: "23514" });
  assert.deepEqual(await balance(), after);
  await rows("update transfers set amount=12.50 where id=$1", [transfer]);
  assert.equal((await balance()).find((item) => item.account_id === destination).accumulated, "32.50");
  await rows("delete from transfers where id=$1", [transfer]);
  assert.deepEqual(await balance(), original);
  [{ id: transfer }] = await rows("insert into transfers(source_account_id,destination_account_id,amount,date) values ($1,$2,1,'2026-11-20') returning id", [source, destination]);
  assert.equal((await balance()).find((item) => item.account_id === destination).forecast, "21.00");
});

test("RLS, GRANTs, hierarquia e chaves bloqueiam acessos e relacionamentos indevidos", async () => {
  assert.equal((await rows("select id from accounts where id=$1", [foreignAccount])).length, 0);
  await assert.rejects(rows("insert into accounts(user_id,name) values ($1,'Alheia')", [other]), { code: "42501" });
  await assert.rejects(rows("insert into categories(name,kind,parent_id) values ('Alheia','expense',$1)", [foreignCategory]), { code: "23514" });
  await assert.rejects(rows("insert into categories(name,kind,parent_id) values ('Tipo errado','income',$1)", [category]), { code: "23503" });
  const [{ id: child }] = await rows("insert into categories(name,kind,parent_id) values ('Aluguel','expense',$1) returning id", [category]);
  await assert.rejects(rows("insert into categories(name,kind,parent_id) values ('Terceiro nível','expense',$1)", [child]), { code: "23503" });
  await assert.rejects(rows("update categories set parent_id=$2 where id=$1", [category, child]), { code: "23503" });
  await assert.rejects(rows("insert into transactions(account_id,description,kind,amount,date,due_date) values ($1,'Alheia','expense',1,current_date,current_date)", [foreignAccount]), { code: "23514" });
  await assert.rejects(rows("insert into transactions(category_id,description,kind,amount,date,due_date) values ($1,'Alheia','expense',1,current_date,current_date)", [foreignCategory]), { code: "23514" });
  await assert.rejects(rows("insert into transactions(description,kind,amount,date,status,settled_date) values ('Inválida','income',1,current_date,'paid',current_date)"), { code: "23514" });

  await rows("update categories set archived_at=now() where id=$1", [category]);
  await assert.rejects(rows("insert into transactions(category_id,description,kind,amount,date,due_date) values ($1,'Arquivada','expense',1,current_date,current_date)", [child]), { code: "23514" });
  await rows("update transactions set description='Histórico preservado' where description='Pago'");
  await rows("update accounts set archived_at=now() where id=$1", [destination]);
  await assert.rejects(rows("insert into transfers(source_account_id,destination_account_id,amount,date) values ($1,$2,1,current_date)", [source, destination]), { code: "23514" });
  assert.equal((await rows("select id from financial_entries where id=$1", [transfer])).length, 1);

  await authenticate(other);
  assert.equal((await rows("select id from financial_entries")).length, 0);
  assert.equal((await rows("select id from transfers")).length, 0);
  assert.equal((await rows("update transfers set amount=99 where id=$1 returning id", [transfer])).length, 0);
  assert.equal((await rows("delete from transfers where id=$1 returning id", [transfer])).length, 0);
  assert.deepEqual(await rows("select account_id from finance_balances('2026-11-15','2026-11-30')"), [{ account_id: foreignAccount }]);
  await db.exec("reset role; set role anon");
  await assert.rejects(rows("select * from financial_entries"), { code: "42501" });
  await assert.rejects(rows("select * from finance_balances(current_date,current_date)"), { code: "42501" });
});

test("cadastros posteriores à migration mantêm a conta e as categorias padrão", async () => {
  const newUser = "10000000-0000-0000-0000-000000000003";
  await db.exec("reset role");
  await rows("insert into auth.users values ($1)", [newUser]);
  await authenticate(newUser);
  assert.deepEqual(await rows("select name, include_available, include_net_worth from accounts"),
    [{ name: "Conta principal", include_available: true, include_net_worth: true }]);
  assert.deepEqual(await rows("select kind, count(*)::int as count from categories group by kind order by kind"),
    [{ kind: "expense", count: 7 }, { kind: "income", count: 3 }]);
});
