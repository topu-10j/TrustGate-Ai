import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, UserPlus, Users, ShieldCheck, KeyRound, Save } from "lucide-react";
import { useWorkspace } from "../state/AuthWorkspace";
import {
  createAdminRole, createWorkspaceMember, getAdminRoles, getWorkspaceMembers,
  resetWorkspaceMemberPassword, updateAdminRole, updateWorkspaceMember
} from "../services/api";

const builtInRoles = new Set(["intern", "employee", "admin"]);
const samePermissions = (a, b) => {
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.length === sb.length && sa.every((value, idx) => value === sb[idx]);
};

export default function AdminAccessManagement({ onExpired }) {
  const { organization } = useWorkspace();
  const loadRequest = useRef(null);
  const [users, setUsers] = useState([]);
  const [nextAfter, setNextAfter] = useState(null);
  const [roles, setRoles] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [passwords, setPasswords] = useState({});
  const [newUser, setNewUser] = useState({ email: "", password: "", role: "employee" });
  const [newRole, setNewRole] = useState({ name: "", permissions: [] });
  const [roleDrafts, setRoleDrafts] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filterDraft, setFilterDraft] = useState({ search: "", role: "", status: "" });
  const [activeFilters, setActiveFilters] = useState({ search: "", role: "", status: "" });

  useEffect(() => {
    setUsers([]); setNextAfter(null); setDrafts({}); setPasswords({}); setRoleDrafts({}); setError(""); setNotice("");
  }, [organization]);

  const load = useCallback(async ({ append = false, after = "" } = {}) => {
    loadRequest.current?.abort();
    const request = new AbortController();
    loadRequest.current = request;
    setBusy(true); setError("");
    try {
      const [userPage, roleData] = await Promise.all([
        getWorkspaceMembers(organization, after, request.signal, { ...activeFilters, limit: 100 }),
        getAdminRoles(request.signal)
      ]);
      if (request.signal.aborted) return;
      setUsers(current => append ? [...current, ...userPage.users] : userPage.users);
      setNextAfter(userPage.nextAfter);
      setRoles(roleData.roles); setPermissions(roleData.permissions);
      setDrafts(current => {
        const next = append ? { ...current } : {};
        for (const user of userPage.users) next[user.email] = { role: user.role, active: user.active };
        return next;
      });
      setRoleDrafts(current => {
        const next = append ? { ...current } : {};
        for (const role of roleData.roles) next[role.name] = [...role.permissions];
        return next;
      });
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure.status === 401) onExpired?.();
      setError(failure.message || "Could not load access records.");
    } finally {
      if (loadRequest.current === request) { loadRequest.current = null; setBusy(false); }
    }
  }, [onExpired, activeFilters, organization]);

  useEffect(() => {
    load();
    return () => { loadRequest.current?.abort(); loadRequest.current = null; };
  }, [load]);

  async function createUser(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await createWorkspaceMember(organization, newUser);
      setNewUser({ email: "", password: "", role: roles.some(role => role.name === "employee") ? "employee" : roles[0]?.name || "" });
      setNotice("User created. Refreshing the user directory."); await load();
    } catch (failure) {
      if (failure.status === 401) onExpired?.();
      setError(failure.message || "Could not create the account.");
    } finally { setBusy(false); }
  }

  async function saveUser(user) {
    const draft = drafts[user.email]; if (!draft) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await updateWorkspaceMember(organization, user.email, { version: user.version, role: draft.role, active: draft.active });
      setNotice(`Updated ${user.email}.`); await load();
    } catch (failure) {
      if (failure.status === 401) onExpired?.();
      if (failure.status === 409 || failure.status === 428) { await load(); setError("This account changed elsewhere. The latest record has been reloaded; review it and try again."); }
      else setError(failure.message || "Could not update the account.");
    } finally { setBusy(false); }
  }

  async function resetPassword(user) {
    const password = passwords[user.email] || "";
    setBusy(true); setError(""); setNotice("");
    try {
      await resetWorkspaceMemberPassword(organization, user.email, user.version, password);
      setPasswords(current => ({ ...current, [user.email]: "" }));
      setNotice(`Password reset completed for ${user.email}.`); await load();
    } catch (failure) {
      if (failure.status === 401) onExpired?.();
      if (failure.status === 409 || failure.status === 428) { await load(); setError("This account changed elsewhere. The latest record has been reloaded; retry with the current version."); }
      else setError(failure.message || "Could not reset the password.");
    } finally { setBusy(false); }
  }

  async function createRole(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await createAdminRole(newRole.name.trim(), newRole.permissions);
      setNewRole({ name: "", permissions: [] }); setNotice("Custom role created."); await load();
    } catch (failure) {
      if (failure.status === 401) onExpired?.();
      setError(failure.message || "Could not create the role.");
    } finally { setBusy(false); }
  }

  async function saveRole(role) {
    setBusy(true); setError(""); setNotice("");
    try {
      await updateAdminRole(role.name, role.version, roleDrafts[role.name] || []);
      setNotice(`Updated role ${role.name}.`); await load();
    } catch (failure) {
      if (failure.status === 401) onExpired?.();
      if (failure.status === 409 || failure.status === 428) { await load(); setError("This role changed elsewhere. The latest record has been reloaded; review it and try again."); }
      else setError(failure.message || "Could not update the role.");
    } finally { setBusy(false); }
  }

  function togglePermission(current, permission) {
    return current.includes(permission) ? current.filter(value => value !== permission) : [...current, permission];
  }

  return <section className="panel mt-5 p-5" aria-label="Admin user and role management">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="flex items-center gap-2 text-sm font-semibold text-main"><Users size={17}/> User & role management</h2><p className="mt-1 text-[11px] text-muted">Server-authorized administration. Updates use the current record version.</p></div>
      <button type="button" onClick={() => load()} disabled={busy} className="panel-soft flex items-center gap-2 rounded-lg px-3 py-2 text-xs disabled:opacity-50"><RefreshCw size={13}/> Refresh</button>
    </div>

    <form onSubmit={createUser} className="mb-5 rounded-xl border border-ui bg-[var(--panel-2)] p-4">
      <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold"><UserPlus size={14}/> Create user</h3>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-[11px] text-muted">Email<input type="email" required autoComplete="off" value={newUser.email} onChange={event=>setNewUser(current=>({...current,email:event.target.value}))} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs"/></label>
        <label className="text-[11px] text-muted">Temporary password<input type="password" required autoComplete="new-password" value={newUser.password} onChange={event=>setNewUser(current=>({...current,password:event.target.value}))} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs"/></label>
        <label className="text-[11px] text-muted">Role<select required value={newUser.role} onChange={event=>setNewUser(current=>({...current,role:event.target.value}))} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs">{roles.map(role=><option key={role.name} value={role.name}>{role.name}</option>)}</select></label>
      </div>
      <button type="submit" disabled={busy || !newUser.password || !newUser.role} className="accent-bg mt-3 rounded-lg px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">Create account</button>
    </form>

    <div className="mb-6">
      <h3 className="mb-2 text-xs font-semibold text-main">Accounts <span className="text-muted">({users.length} loaded)</span></h3>
      <form onSubmit={event=>{event.preventDefault();setActiveFilters({...filterDraft});}} className="mb-3 grid gap-2 rounded-xl border border-ui bg-[var(--panel-2)] p-3 sm:grid-cols-[1.5fr_1fr_1fr_auto]">
        <label className="text-[10px] text-muted">Search email<input value={filterDraft.search} maxLength={100} onChange={event=>setFilterDraft(current=>({...current,search:event.target.value}))} placeholder="Search accounts" className="input-ui mt-1 block w-full rounded-lg px-2 py-2 text-xs"/></label>
        <label className="text-[10px] text-muted">Role<select value={filterDraft.role} onChange={event=>setFilterDraft(current=>({...current,role:event.target.value}))} className="input-ui mt-1 block w-full rounded-lg px-2 py-2 text-xs"><option value="">All roles</option>{roles.map(role=><option key={role.name} value={role.name}>{role.name}</option>)}</select></label>
        <label className="text-[10px] text-muted">Status<select value={filterDraft.status} onChange={event=>setFilterDraft(current=>({...current,status:event.target.value}))} className="input-ui mt-1 block w-full rounded-lg px-2 py-2 text-xs"><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option></select></label>
        <button type="submit" disabled={busy} className="accent-bg self-end rounded-lg px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">Apply filters</button>
      </form>
      <div className="space-y-2">{users.map(user=>{
        const draft=drafts[user.email] || {role:user.role,active:user.active};
        return <article key={user.email} className="rounded-xl border border-ui p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="break-all text-xs font-semibold text-main">{user.email}</p><p className="mt-1 text-[10px] text-muted">Record version {user.version} · {user.active?"Active":"Suspended"}</p></div><span className="rounded-md border border-ui px-2 py-1 text-[10px] text-muted">{user.role}</span></div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <label className="text-[10px] text-muted">Assigned role<select value={draft.role} disabled={busy} onChange={event=>setDrafts(current=>({...current,[user.email]:{...draft,role:event.target.value}}))} className="input-ui mt-1 block w-full rounded-lg px-2 py-2 text-xs">{roles.map(role=><option key={role.name} value={role.name}>{role.name}</option>)}</select></label>
            <label className="flex items-center gap-2 py-2 text-xs text-muted"><input type="checkbox" checked={Boolean(draft.active)} disabled={busy} onChange={event=>setDrafts(current=>({...current,[user.email]:{...draft,active:event.target.checked}}))}/> Active</label>
            <button type="button" onClick={()=>saveUser(user)} disabled={busy || (draft.role===user.role && draft.active===user.active)} className="panel-soft flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs disabled:opacity-40"><Save size={13}/> Save</button>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-ui pt-3">
            <label className="min-w-0 flex-1 text-[10px] text-muted">Reset password<input type="password" autoComplete="new-password" value={passwords[user.email]||""} onChange={event=>setPasswords(current=>({...current,[user.email]:event.target.value}))} className="input-ui mt-1 block w-full rounded-lg px-2 py-2 text-xs"/></label>
            <button type="button" onClick={()=>resetPassword(user)} disabled={busy || !passwords[user.email]} className="panel-soft flex items-center gap-1 rounded-lg px-3 py-2 text-xs disabled:opacity-40"><KeyRound size={13}/> Reset</button>
          </div>
        </article>;
      })}</div>
      {nextAfter && <button type="button" disabled={busy} onClick={()=>load({append:true,after:nextAfter})} className="panel-soft mt-3 rounded-lg px-3 py-2 text-xs disabled:opacity-40">Load next 100 accounts</button>}
      {!users.length && !busy && <p className="py-4 text-xs text-muted">No accounts were returned.</p>}
    </div>

    <div className="border-t border-ui pt-5">
      <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold text-main"><ShieldCheck size={14}/> Custom roles & assignable permissions</h3>
      <form onSubmit={createRole} className="mb-4 rounded-xl border border-ui bg-[var(--panel-2)] p-4">
        <label className="block text-[10px] text-muted">New role name<input value={newRole.name} onChange={event=>setNewRole(current=>({...current,name:event.target.value}))} pattern="[a-z][a-z0-9_-]{0,31}" required className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs" placeholder="analyst"/></label>
        <p className="mb-2 mt-3 text-[10px] text-muted">Select permissions returned by the backend:</p>
        <div className="grid gap-2 sm:grid-cols-2">{permissions.map(permission=><label key={permission} className="flex items-center gap-2 text-[10px] text-muted"><input type="checkbox" checked={newRole.permissions.includes(permission)} onChange={()=>setNewRole(current=>({...current,permissions:togglePermission(current.permissions,permission)}))}/>{permission}</label>)}</div>
        <button type="submit" disabled={busy || !newRole.name.trim()} className="accent-bg mt-3 rounded-lg px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">Create custom role</button>
      </form>
      <div className="space-y-3">{roles.map(role=>{
        const editable=!builtInRoles.has(role.name);
        const selected=roleDrafts[role.name] || [];
        return <article key={role.name} className="rounded-xl border border-ui p-3">
          <div className="flex items-center justify-between gap-2"><div><p className="text-xs font-semibold text-main">{role.name}</p><p className="text-[10px] text-muted">Version {role.version} · {editable?"Custom role":"Built-in role — read only"}</p></div>{editable&&<button type="button" onClick={()=>saveRole(role)} disabled={busy || samePermissions(selected,role.permissions)} className="panel-soft flex items-center gap-1 rounded-lg px-3 py-2 text-xs disabled:opacity-40"><Save size={13}/> Save</button>}</div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">{permissions.map(permission=><label key={permission} className={`flex items-center gap-2 text-[10px] ${editable?"text-muted":"text-subtle"}`}><input type="checkbox" disabled={!editable||busy} checked={selected.includes(permission)} onChange={()=>setRoleDrafts(current=>({...current,[role.name]:togglePermission(selected,permission)}))}/>{permission}</label>)}</div>
        </article>;
      })}</div>
    </div>
    {error && <p role="alert" className="mt-3 text-xs text-red-400">{error}</p>}
    {notice && <p role="status" className="mt-3 text-xs text-emerald-500">{notice}</p>}
  </section>;
}
