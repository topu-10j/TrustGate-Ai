import { useState } from "react";
import { Moon, Sun, Palette, ShieldCheck, SlidersHorizontal, Wifi, WifiOff, RefreshCw } from "lucide-react";
import PageHeader from "../components/PageHeader";
import { API_BASE_URL, API_MODE, IS_MOCK_MODE, checkBackendConnection } from "../services/api";
import { useWorkspace } from "../state/AuthWorkspace";
import AccountSecurityControls from "../components/AccountSecurityControls";
import AdminAccessManagement from "../components/AdminAccessManagement";
import AccountScopeControls from "../components/AccountScopeControls";
export default function Settings({theme,setTheme}){
  const { role, expire } = useWorkspace();
  const [status,setStatus]=useState(null); const [checking,setChecking]=useState(false);
  async function testConnection(){setChecking(true);const result=await checkBackendConnection();setStatus(result);setChecking(false);if(result.sessionValid===false)expire();}
  return <div className="max-w-3xl"><PageHeader eyebrow="PREFERENCES" title="Settings" description="Customize the TrustGate workspace and verify your backend connection."/>
    <section className="panel mb-5 p-5"><div className="mb-5 flex items-center gap-3"><div className="accent-soft rounded-xl p-3"><Palette size={20}/></div><div><h3 className="text-sm font-semibold text-main">Appearance</h3><p className="text-[11px] text-muted">Choose your preferred workspace theme.</p></div></div>
      <div className="grid gap-3 sm:grid-cols-2">{[{id:"dark",name:"Dark mode",desc:"Deep navy surfaces and vivid accents",icon:Moon},{id:"light",name:"Light mode",desc:"Bright surfaces and softer contrast",icon:Sun}].map(x=>{const I=x.icon;return <button key={x.id} onClick={()=>setTheme(x.id)} className={`rounded-xl border p-4 text-left transition ${theme===x.id?"border-[var(--accent)] bg-[var(--accent-soft)]":"border-ui bg-[var(--panel-2)]"}`}><div className="flex items-center justify-between"><I size={20} className={theme===x.id?"accent-text":"text-muted"}/><span className={`h-3 w-3 rounded-full border ${theme===x.id?"border-[var(--accent)] bg-[var(--accent)]":"border-subtle"}`}/></div><p className="mt-4 text-sm font-semibold text-main">{x.name}</p><p className="mt-1 text-[10px] text-muted">{x.desc}</p></button>})}</div>
      <button type="button" onClick={()=>{setTheme("dark");setStatus(null);}} className="mt-3 rounded-lg border border-ui px-3 py-2 text-xs text-muted hover:bg-[var(--panel-2)]">Reset preferences</button>
    </section>
    <section className="panel mb-5 p-5"><div className="flex items-center gap-3"><div className="accent-soft rounded-xl p-3"><Wifi size={20}/></div><div><h3 className="text-sm font-semibold text-main">Backend API Connection</h3><p className="text-[11px] text-muted">Check the authenticated backend session endpoint.</p></div></div>
      <div className="mt-5 rounded-xl border border-ui bg-[var(--panel-2)] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] text-muted">API Base URL</p><p className="mt-1 break-all text-xs font-medium text-main">{API_BASE_URL}</p></div><span className="rounded-md border border-ui px-2 py-1 text-[10px] text-muted">{API_MODE.toUpperCase()} MODE</span></div>
      <button onClick={testConnection} disabled={checking} className="mt-4 flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-xs font-semibold text-slate-950 disabled:opacity-50">{checking?<RefreshCw size={14} className="animate-spin"/>:<Wifi size={14}/>} {checking?"Testing connection...":"Test Backend Connection"}</button>
      {status&&<div className={`mt-3 flex items-start gap-2 rounded-lg border p-3 text-xs ${status.connected&&status.sessionValid!==false?"border-emerald-500/30 text-emerald-500":"border-amber-500/30 text-amber-500"}`}>{status.connected&&status.sessionValid!==false?<ShieldCheck size={15}/>:<WifiOff size={15}/>}<div><p className="font-semibold">{status.sessionValid===false?"Backend reachable · session expired":status.connected?"Backend connected":"Backend not reachable"}</p><p className="mt-1 opacity-80">{status.sessionValid===false?"The backend returned 401 for the current session. Sign in again.":status.connected?"GET /api/auth/me responded successfully or confirmed the server is reachable.":`${status.error||"Connection failed"}. Check backend server, URL and CORS settings.`}</p></div></div>}
      <p className="mt-3 text-[10px] text-muted">The local backend URL works by default. If you set VITE_API_BASE_URL in a frontend .env file, restart Vite.</p></div>
    </section>
    <section className="panel p-5"><div className="flex items-center gap-3"><div className="accent-soft rounded-xl p-3"><ShieldCheck size={20}/></div><div><h3 className="text-sm font-semibold text-main">Security preferences</h3><p className="text-[11px] text-muted">Frontend connection preferences.</p></div></div><div className="mt-5 divide-y divide-[var(--border)]">{[["Authenticated session","The session is restored from the server-side HttpOnly cookie on page refresh."],["Role permissions","Admin-only navigation is hidden for Employee and Intern; the backend must enforce all API authorization."],["Notification status","Admin live incident notifications use a credentialed EventSource connection and are closed when the workspace unmounts."]].map(x=><div key={x[0]} className="flex items-center justify-between gap-3 py-4"><div><p className="text-xs font-medium text-main">{x[0]}</p><p className="mt-1 text-[10px] text-muted">{x[1]}</p></div><SlidersHorizontal size={16} className="text-subtle"/></div>)}</div></section>
    {IS_MOCK_MODE ? <p className="panel mt-5 p-4 text-xs text-muted">MFA, organization switching, and administrative user/role APIs are disabled in test-only fixture mode. Connect the current Member 01 PostgreSQL backend to use these controls.</p> : <AccountSecurityControls />}
    {role === "admin" && !IS_MOCK_MODE && <>
      <AdminAccessManagement onExpired={expire} />
      <AccountScopeControls onExpired={expire} />
    </>}
  </div>;
}
