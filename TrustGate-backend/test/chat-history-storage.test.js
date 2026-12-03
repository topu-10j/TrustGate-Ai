import { test } from "node:test";
import assert from "node:assert/strict";
import { createPostgresChatHistory, historyContent } from "../src/postgres-chat-history.js";

const owner = { email: "intern@example.invalid", role: "intern", mode: "general" };
const doc = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const clean = { decision: "ALLOW", threats: [], masked_prompt: "Hello" };
async function fixture(reply = { rows: [], rowCount: 0 }) {
  const calls = [];
  const store = await createPostgresChatHistory({ async query(sql, args) {
    calls.push({ sql, args });
    return reply;
  }});
  return { store, calls };
}

test("history storage accepts only clean unchanged text", () => {
  assert.equal(historyContent("Hello", clean), "Hello");
  for (const scan of [null, {...clean, decision: "WARN"}, {...clean, decision: "BLOCK"}, {...clean, threats:["EMAIL"]}, {...clean, masked_prompt:"[MASKED]"}, {...clean, threats:undefined}]) {
    assert.equal(historyContent("Hello", scan), null);
  }
  assert.equal(historyContent("x".repeat(1001), {...clean, masked_prompt:"x".repeat(1001)}), null);
});

test("history schema separates modes and owns rows by account", async () => {
  const { calls } = await fixture();
  assert.match(calls[0].sql, /REFERENCES trustgate_accounts\(email\) ON DELETE CASCADE/);
  assert.match(calls[0].sql, /mode IN \('general', 'enterprise'\)/);
  assert.match(calls[0].sql, /mode <> 'general' OR/);
  assert.match(calls[0].sql, /email, mode, created_at DESC, id DESC/);
});

test("save parameterizes owner and text and rechecks current access", async () => {
  const { store, calls } = await fixture({ rows: [{ id }], rowCount: 1 });
  const question = "What's new?";
  assert.equal(await store.save({...owner, mode:"enterprise", question, answer:"Answer", vaultIds:[doc], catalogIds:["office-hours"], allowedCatalogIds:["office-hours"]}), id);
  const { sql, args } = calls[1];
  assert.deepEqual(args.slice(1), ["intern",owner.email,"enterprise",question,"Answer",[doc],["office-hours"],["office-hours"],["public"]]);
  assert.match(sql, /a\.email = \$3 AND a\.role = \$2/);
  assert.match(sql, /scan_status = 'clean' AND d\.archived_at IS NULL/);
  assert.match(sql, /granted\.email = \$3/);
  assert.ok(!sql.includes(question));
});

test("general history cannot store company source IDs or invalid data", async () => {
  const { store, calls } = await fixture();
  const row = {...owner, question:"Hello", answer:"Hi"};
  await assert.rejects(store.save({...row,vaultIds:[doc]}));
  await assert.rejects(store.save({...row,catalogIds:["office-hours"]}));
  await assert.rejects(store.save({...row,mode:"unknown"}));
  await assert.rejects(store.save({...row,answer:""}));
  await assert.rejects(store.save({...row,mode:"enterprise",vaultIds:["bad-id"]}));
  assert.equal(calls.length, 1);
});

test("history read checks owner mode current role and all source permissions", async () => {
  const { store, calls } = await fixture({ rows: [{ id, mode:"enterprise", question:"Hello", answer:"Hi", vault_ids:[doc],catalog_ids:[], created_at:"2026-12-04T00:00:00Z" }] });
  const rows = await store.list({...owner,mode:"enterprise",allowedCatalogIds:["office-hours"]});
  assert.deepEqual(rows,[{id,mode:"enterprise",question:"Hello",answer:"Hi",sourceIds:[doc],createdAt:"2026-12-04T00:00:00.000Z"}]);
  const { sql,args } = calls[1];
  assert.deepEqual(args,["enterprise","intern",owner.email,["office-hours"],["public"]]);
  assert.match(sql,/h\.mode = \$1 AND a\.role = \$2 AND h\.email = \$3/);
  assert.match(sql,/h\.role_at_write = a\.role/);
  assert.match(sql,/h\.catalog_ids <@ \$4::text\[\]/);
  assert.match(sql,/unnest\(h\.vault_ids\)/);
  assert.match(sql,/granted\.email = \$3/);
  assert.match(sql,/LIMIT 100/);
});

test("missing or no-longer-authorized account/source does not save a row", async () => {
  const { store } = await fixture();
  assert.equal(await store.save({...owner,question:"Hello",answer:"Hi"}),null);
});

test("delete uses authenticated owner and ID and rejects malformed IDs", async () => {
  const { store, calls } = await fixture({ rows:[],rowCount:0 });
  assert.equal(await store.remove(owner.email,"bad-id"),false);
  assert.equal(calls.length,1);
  assert.equal(await store.remove(owner.email,id),false);
  assert.match(calls[1].sql,/WHERE email = \$1 AND id = \$2::uuid/);
  assert.deepEqual(calls[1].args,[owner.email,id]);
});
