import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "../src/server.js";
import { listenForFetch } from "../test-support/http-server.js";
import { randomUUID } from "node:crypto";

const clean = text => ({decision:"ALLOW", threats:[], masked_prompt:text});
const doc = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const general = message => ({message, mode:"general"});
const enterprise = message => ({message, mode:"enterprise"});
async function setup(t, overrides = {}) {
  const saved = [], searches = [], providerCalls = [];
  const history = {
    async save(row) { const id = randomUUID(); saved.push({...row,id}); return id; },
    async list({email,mode}) { return saved.filter(row => row.email === email && row.mode === mode); },
    async remove(email,id) { const i = saved.findIndex(row => row.email === email && row.id === id); if (i < 0) return false; saved.splice(i,1); return true; }
  };
  const server = createServer({
    accountSource:"postgres", authenticate:async email => ({email,role:email.startsWith("admin") ? "admin" : "intern"}),
    history, vault:{},
    knowledge:{async isChatPaused(){return false;}, async recordPromptBlock(){}, async recordIncident(){},
      async search(question){searches.push(question); return question.includes("Orientation") ? [{id:doc,title:"Handbook",body:"Orientation is Tuesday."}] : []; }},
    async scanPrompt(text){
      if(text.includes("BLOCK_FIXTURE")) return { ...clean(text),decision:"BLOCK" };
      if(text.includes("demo@example.com")) return { ...clean(text.replaceAll("demo@example.com","[MASKED_EMAIL]")),threats:["EMAIL"] };
      return clean(text);
    },
    async generateGeneral(input){providerCalls.push(input);return "General answer.";},
    async generateGrounded(){return "Orientation is Tuesday.";},
    async generateAnswer(){return "Office hours fixture.";},
    ...overrides
  });
  const base = await listenForFetch(t,server);
  const request = (path,{method="GET",body,cookie,origin}={}) => fetch(base+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin}:{}),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  async function login(email="intern@example.org") {
    const res = await request("/api/auth/login",{method:"POST",body:{email,password:"test-only"}});
    assert.equal(res.status,200);
    const cookie = res.headers.get("set-cookie").split(";")[0];
    return {chat:body=>request("/api/chat",{method:"POST",body,cookie}), list:mode=>request("/api/chat/history?mode="+mode,{cookie}), remove:id=>request("/api/chat/history/"+id,{method:"DELETE",cookie}), request:(path,opts={})=>request(path,{...opts,cookie})};
  }
  return {login,request,saved,searches,providerCalls};
}

test("history API requires authentication and rejects extra owner or invalid mode fields",async t=>{
  const api=await setup(t);
  assert.equal((await api.request("/api/chat/history?mode=general")).status,401);
  assert.equal((await api.request("/api/chat/history/"+doc,{method:"DELETE"})).status,401);
  const user=await api.login();
  for(const q of ["","?mode=bad","?mode=general&mode=enterprise","?mode=general&email=admin@example.org"]){
    assert.equal((await user.request("/api/chat/history"+q)).status,400);
  }
});

test("clean general turn is saved with authenticated owner and no company sources",async t=>{
  const api=await setup(t);const user=await api.login();
  const res=await user.chat(general("Hello"));assert.equal(res.status,200);const body=await res.json();
  assert.equal(body.historyId,api.saved[0].id);
  assert.deepEqual(api.saved[0],{id:body.historyId,email:"intern@example.org",role:"intern",mode:"general",question:"Hello",answer:"General answer.",vaultIds:[],catalogIds:[],allowedCatalogIds:[]});
  assert.equal(api.searches.length,0);
  assert.deepEqual(api.providerCalls,[{question:"Hello"}]);
});

test("enterprise history tracks vault and catalog source IDs separately",async t=>{
  const api=await setup(t);const user=await api.login();
  assert.equal((await user.chat(enterprise("Orientation details"))).status,200);
  assert.equal((await user.chat(enterprise("What are the office hours?"))).status,200);
  assert.deepEqual(api.saved[0].vaultIds,[doc]);assert.deepEqual(api.saved[0].catalogIds,[]);
  assert.deepEqual(api.saved[1].vaultIds,[]);assert.deepEqual(api.saved[1].catalogIds,["office-hours"]);
  assert.ok(api.saved[1].allowedCatalogIds.includes("office-hours"));
  assert.ok(!api.saved[1].allowedCatalogIds.includes("confidential-budget"));
});

test("history lists separate modes and an Admin cannot read or delete another account's turns",async t=>{
  const api=await setup(t);const user=await api.login();const admin=await api.login("admin@example.org");
  const id=(await (await user.chat(general("Hello"))).json()).historyId;
  await user.chat(enterprise("Orientation details"));
  assert.equal((await (await user.list("general")).json()).history.length,1);
  assert.equal((await (await user.list("enterprise")).json()).history.length,1);
  assert.deepEqual((await (await admin.list("general")).json()).history,[]);
  assert.equal((await admin.remove(id)).status,404);
  assert.equal((await user.remove(id)).status,204);
  assert.equal((await user.remove(id)).status,404);
  assert.deepEqual((await (await user.list("general")).json()).history,[]);
});

test("flagged input, blocked requests and denied catalog access never save history",async t=>{
  const api=await setup(t);const user=await api.login();
  const flagged=await user.chat(general("Contact demo@example.com"));assert.equal(flagged.status,200);assert.equal((await flagged.json()).historyId,null);
  assert.equal((await user.chat(general("BLOCK_FIXTURE"))).status,403);
  assert.equal((await user.chat(enterprise("What is the confidential budget?"))).status,403);
  assert.equal(api.saved.length,0);
});

test("masked output is never persisted",async t=>{
  const api=await setup(t,{generateGeneral:async()=>"Contact demo@example.com"});const user=await api.login();
  const r=await user.chat(general("Hello"));assert.equal(r.status,200);const body=await r.json();
  assert.equal(body.answer,"Contact [MASKED_EMAIL]");assert.equal(body.historyId,null);assert.equal(api.saved.length,0);
});

test("source-less enterprise turns do not create history",async t=>{
  const api=await setup(t);const user=await api.login();
  for(const message of ["Hi","Unrelated topic"]){const r=await user.chat(enterprise(message));assert.equal(r.status,200);assert.equal((await r.json()).historyId,null);}
  assert.equal(api.saved.length,0);
});

test("enterprise follow-up with flagged combined context is not persisted",async t=>{
  const api=await setup(t,{scanPrompt:async text=>text==="Orientation details Tell me more"?{...clean(text),decision:"WARN",threats:["EMAIL"]}:clean(text)});
  const user=await api.login();assert.equal((await user.chat(enterprise("Orientation details"))).status,200);
  const r=await user.chat(enterprise("Tell me more"));assert.equal(r.status,200);assert.equal((await r.json()).historyId,null);assert.equal(api.saved.length,1);
});

test("storage outage returns a redacted 503 and authorization change denies saving",async t=>{
  let fail=true;
  const api=await setup(t,{history:{async save(){if(fail)throw new Error("PRIVATE_DB_DETAIL");return null;},async list(){throw new Error("PRIVATE_DB_DETAIL");}}});
  const user=await api.login();let r=await user.chat(general("Hello"));assert.equal(r.status,503);assert.equal((await r.json()).code,"HISTORY_UNAVAILABLE");
  r=await user.list("general");assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/PRIVATE_DB_DETAIL/);
  fail=false;r=await user.chat(enterprise("Orientation details"));assert.equal(r.status,403);assert.equal((await r.json()).code,"ACCESS_DENIED");
});

test("history disabled preserves legacy chat response; enabled CORS permits history delete",async t=>{
  const old=await setup(t,{history:undefined});const user=await old.login();
  assert.deepEqual(await (await user.chat(general("Hello"))).json(),{answer:"General answer.",source:null,sources:[]});
  assert.equal((await user.list("general")).status,404);
  const api=await setup(t);const res=await api.request("/api/chat/history/"+doc,{method:"OPTIONS",origin:"http://127.0.0.1:5173"});
  assert.equal(res.status,204);assert.match(res.headers.get("access-control-allow-methods"),/DELETE/);
});
