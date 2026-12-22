import assert from "node:assert/strict";
import { readFile,readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("edição em lote de categorias limita-se aos lançamentos bancários elegíveis",async(t)=>{
 const db=new PGlite();t.after(()=>db.close());
 const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
 await db.exec("create role authenticated;create role anon;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon");
 await db.exec(await readFile(new URL("../supabase/schema.sql",import.meta.url),"utf8"));
 const migrations=new URL("../supabase/migrations/",import.meta.url);for(const file of (await readdir(migrations)).filter((name)=>name.endsWith(".sql")).sort())await db.exec(await readFile(new URL(file,migrations),"utf8"));
 const user=randomUUID();await rows("insert into auth.users values($1)",[user]);await db.exec("set role authenticated");await rows("select set_config('request.jwt.claim.sub',$1,false)",[user]);
 const [{id:a}]=await rows("select id from categories where kind='expense' order by name limit 1");const [{id:b}]=await rows("insert into categories(name,kind) values('Categoria em lote','expense') returning id");
 const [{id:x}]=await rows("insert into transactions(description,amount,kind,date,status,settled_date,category_id) values('A',10,'expense',current_date,'paid',current_date,$1) returning id",[a]);
 const [{id:y}]=await rows("insert into transactions(description,amount,kind,date,status,settled_date,category_id) values('B',20,'expense',current_date,'paid',current_date,$1) returning id",[a]);
 assert.equal((await rows("select finance_bulk_category($1,$2) changed",[[x,y],b]))[0].changed,2);
 assert.equal((await rows("select count(*)::int n from transactions where id=any($1) and category_id=$2",[[x,y],b]))[0].n,2);
 await assert.rejects(rows("select finance_bulk_category($1,$2)",[[x,randomUUID()],b]),{code:"22023"});
 assert.equal((await rows("select finance_bulk_delete($1) removed",[[x]]))[0].removed,1);
 assert.equal((await rows("select count(*)::int n from transactions where id=$1",[x]))[0].n,0);
});
