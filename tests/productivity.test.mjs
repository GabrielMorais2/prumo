import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("edição em lote de categorias limita-se aos lançamentos bancários elegíveis", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
  await db.exec(
    "create role authenticated;create role anon;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon",
  );
  await db.exec(await readFile(new URL("../supabase/schema.sql", import.meta.url), "utf8"));
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort())
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  const user = randomUUID();
  await rows("insert into auth.users values($1)", [user]);
  await db.exec("set role authenticated");
  await rows("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  const [{ id: account }] = await rows(
    "insert into accounts(name,type,initial_balance) values('Teste','checking',100) returning id",
  );
  const adjust = (before, after, key = randomUUID()) =>
    rows("select finance_adjust($1,$2,current_date,$3,$4,'teste')", [key, account, before, after]);
  const key = randomUUID();
  await adjust(100, 120, key);
  await adjust(100, 120, key);
  await adjust(120, 90);
  await assert.rejects(adjust(100, 150), { code: "40001" });
  assert.equal(
    (
      await rows(
        "select accumulated::numeric::int total from finance_balances(current_date,current_date) where account_id=$1",
        [account],
      )
    )[0].total,
    90,
  );
  assert.equal((await rows("select count(*)::int n from financial_entries"))[0].n, 0);
  for (const kind of ["income", "expense"]) {
    const [{ id }] = await rows(
      "insert into transactions(description,amount,kind,date,due_date) values('Novo',12,$1,current_date,current_date) returning id",
      [kind],
    );
    const payload = JSON.stringify([
      {
        id,
        account,
        kind,
        expected: 12,
        amount: 13,
        notes: "ok",
        day: new Date().toLocaleDateString("sv-SE", { timeZone: "America/Recife" }),
      },
    ]);
    await rows("select finance_review('settle',$1)", [payload]);
    await assert.rejects(rows("select finance_review('settle',$1)", [payload]));
    assert.equal(
      (await rows("select status from transactions where id=$1", [id]))[0].status,
      kind === "income" ? "received" : "paid",
    );
  }
  const [{ id: original }] = await rows("select id from balance_adjustments where delta=-30");
  await rows("select finance_adjust($1,$2,current_date,90,null,'Reversão',$3)", [randomUUID(), account, original]);
  await assert.rejects(
    rows("select finance_adjust($1,$2,current_date,120,null,'Reversão',$3)", [randomUUID(), account, original]),
  );
  const [{ id: a }] = await rows("select id from categories where kind='expense' order by name limit 1");
  const [{ id: b }] = await rows(
    "insert into categories(name,kind) values('Categoria em lote','expense') returning id",
  );
  const [{ id: x }] = await rows(
    "insert into transactions(description,amount,kind,date,status,settled_date,category_id) values('A',10,'expense',current_date,'paid',current_date,$1) returning id",
    [a],
  );
  const [{ id: y }] = await rows(
    "insert into transactions(description,amount,kind,date,status,settled_date,category_id) values('B',20,'expense',current_date,'paid',current_date,$1) returning id",
    [a],
  );
  assert.equal((await rows("select finance_bulk_category($1,$2) changed", [[x, y], b]))[0].changed, 2);
  assert.equal(
    (await rows("select count(*)::int n from transactions where id=any($1) and category_id=$2", [[x, y], b]))[0].n,
    2,
  );
  await assert.rejects(rows("select finance_bulk_category($1,$2)", [[x, randomUUID()], b]), { code: "22023" });
  assert.equal((await rows("select finance_bulk_delete($1) removed", [[x]]))[0].removed, 1);
  assert.equal((await rows("select count(*)::int n from transactions where id=$1", [x]))[0].n, 0);
  await rows("insert into prumo_preferences(expense,hidden,privacy) values($1,array['charts'],true)", [account]);
  await rows(
    "insert into prumo_templates(name,description,kind,category_id,account_id) values('Táxi','Corrida','expense',$1,$2)",
    [b, account],
  );
  await rows("insert into prumo_reads(event) values('first'),('second')");
  await rows("insert into prumo_rules(keyword,category_id) values('uber',$1)", [b]);
  assert.equal((await rows("select prumo_suggest('Úber corrida','expense') category"))[0].category, b);
  assert.equal((await rows("select prumo_suggest('Úber corrida','income') category"))[0].category, null);
  await rows("update accounts set archived_at=now() where id=$1", [account]);
  assert.equal((await rows("select expense from prumo_preferences"))[0].expense, null);
  const foreign = randomUUID();
  await db.exec("reset role");
  await rows("insert into auth.users values($1)", [foreign]);
  await db.exec("set role authenticated");
  await rows("select set_config('request.jwt.claim.sub',$1,false)", [foreign]);
  for (const table of ["prumo_preferences", "prumo_templates", "prumo_rules", "prumo_reads", "balance_adjustments"])
    assert.equal((await rows("select * from " + table)).length, 0);
  await assert.rejects(rows("insert into prumo_preferences(expense) values($1)", [account]));
  await assert.rejects(adjust(120, 1));
});
