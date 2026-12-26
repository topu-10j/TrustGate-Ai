import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getCurrentUser, getAuditEvents, login as apiLogin, logout as apiLogout, switchOrganization as apiSwitchOrganization, getIncidents } from "../services/api";

const WorkspaceContext = createContext(null);
export const roleLabels = { intern: "Intern", employee: "Employee", admin: "Admin" };
export function useWorkspace() { return useContext(WorkspaceContext); }

function stableEventKey(event) { return event.id ? String(event.id) : [event.timestamp, event.role, event.decision, event.reasonCode].join("|"); }
function normalizeUser(user) { if (!user || typeof user.role !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/.test(user.role)) throw new Error("Backend returned an invalid user role."); return user; }

export function AuthWorkspace({ children }) {
  const [user, setUserState] = useState(null);
  const currentUser = useRef(null);
  const clearCookieBeforeLogin = useRef(false);
  const setUser = useCallback(next => { currentUser.current = next; setUserState(next); }, []);
  const [organization, setOrganization] = useState(null);
  const [securityPollingPaused, setSecurityPollingPaused] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const authOperation = useRef(false);
  const [canReadIncidents, setCanReadIncidents] = useState(false);
  const [authError, setAuthError] = useState("");
  const [audit, setAudit] = useState({ events: [], pending: false, loaded: false, error: "", lastUpdated: null });
  const [newEvents, setNewEvents] = useState([]);
  const [revision, setRevision] = useState(0);
  const knownAuditKeys = useRef(new Set());
  const firstAuditLoad = useRef(false);
  const refreshAudit = useCallback(() => setRevision((n) => n + 1), []);
  const clearNewEvents = useCallback(() => setNewEvents([]), []);

  const clearPrivate = useCallback(() => {
    setAudit({ events: [], pending: false, loaded: false, error: "", lastUpdated: null });
    setNewEvents([]); setCanReadIncidents(false); knownAuditKeys.current = new Set(); firstAuditLoad.current = false;
  }, []);
  const restore = useCallback(async (signal) => {
    try { const data = await getCurrentUser(signal); if (!signal?.aborted) { setUser(normalizeUser(data?.user)); setOrganization(data?.organization || "default"); } }
    catch (error) {
      if (signal?.aborted) return;
      if (error.status === 401) clearCookieBeforeLogin.current = true;
      else setAuthError(error.message);
    } finally { if (!signal?.aborted) setRestoring(false); }
  }, [setUser]);
  useEffect(() => { const controller = new AbortController(); restore(controller.signal); return () => controller.abort(); }, [restore]);

  const signIn = useCallback(async (email, password, verification, organizationSlug) => {
    if (authOperation.current) throw new Error("An authentication request is already running.");
    authOperation.current = true;
    setAuthError(""); setAuthLoading(true); clearPrivate();
    try {
      if (clearCookieBeforeLogin.current) {
        try { await apiLogout(); }
        catch (logoutError) { if (logoutError.status !== 401 && logoutError.status !== 403 && logoutError.status !== 404) throw logoutError; }
        finally { clearCookieBeforeLogin.current = false; }
      }
      const data = await apiLogin(email, password, verification, organizationSlug);
      setUser(normalizeUser(data?.user)); setOrganization(data?.organization || organizationSlug || "default");
      return data.user;
    } catch (error) { setUser(null); setOrganization(null); setAuthError(error.message); throw error; }
    finally { authOperation.current = false; setAuthLoading(false); }
  }, [clearPrivate, setUser]);
  const switchWorkspace = useCallback(async (organizationSlug, password, verification) => {
    if (authOperation.current) throw new Error("An authentication request is already running.");
    authOperation.current = true;
    setAuthError(""); setAuthLoading(true);
    try {
      const data = await apiSwitchOrganization(organizationSlug, password, verification);
      setUser(normalizeUser(data?.user)); setOrganization(data?.organization || organizationSlug);
      clearPrivate();
      return data;
    } finally { authOperation.current = false; setAuthLoading(false); }
  }, [clearPrivate, setUser]);
  const signOut = useCallback(async () => {
    if (authOperation.current) return;
    authOperation.current = true;
    setAuthLoading(true); setUser(null); setOrganization(null); clearPrivate();
    try { await apiLogout(); setAuthError(""); }
    catch (error) { clearCookieBeforeLogin.current = true; setAuthError(error.status === 401 ? "Session already expired." : `Could not confirm server sign-out: ${error.message}`); }
    finally { authOperation.current = false; setUser(null); setOrganization(null); setSecurityPollingPaused(false); clearPrivate(); setAuthLoading(false); }
  }, [clearPrivate, setUser]);
  const expire = useCallback(() => { if (authOperation.current || currentUser.current !== user) return; clearCookieBeforeLogin.current = true; setUser(null); setOrganization(null); setSecurityPollingPaused(false); clearPrivate(); setAuthError("Your session expired. Please sign in again."); }, [clearPrivate, setUser, user]);

  const observeSession = useCallback(data => {
    if (!data || !user || currentUser.current !== user || authOperation.current) return;
    const next = data.user;
    if (typeof next?.email !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/.test(next.role)) return;
    const nextOrganization = data.organization || "default";
    if (next.role === user.role && next.email === user.email && nextOrganization === organization) return;
    clearPrivate();
    setUser(next); setOrganization(nextOrganization);
  }, [user, organization, clearPrivate, setUser]);

  useEffect(() => {
    if (!user) { clearPrivate(); return; }
    if (securityPollingPaused || authLoading) return;
    const controller = new AbortController(); let inFlight = false; let deniedStop = false;
    const load = async () => {
      if (inFlight || deniedStop || controller.signal.aborted) return; inFlight = true;
      setAudit((a) => ({ ...a, pending: !a.loaded, error: "" }));
      try {
        const events = await getAuditEvents(controller.signal); if (controller.signal.aborted || currentUser.current !== user) return;
        const keys = new Set(events.map(stableEventKey));
        if (firstAuditLoad.current) { const incoming = events.filter(e => !knownAuditKeys.current.has(stableEventKey(e))); if (incoming.length) setNewEvents(a => [...incoming, ...a].slice(0, 30)); }
        knownAuditKeys.current = keys; firstAuditLoad.current = true;
        setAudit({ events, pending: false, loaded: true, error: "", lastUpdated: new Date().toISOString() });
      } catch (error) { if (controller.signal.aborted || currentUser.current !== user) return; const denied = error.status === 403 || error.status === 404; if (denied) deniedStop = true; if (error.status === 401) expire(); else {
        if (denied) setNewEvents([]);
        setAudit(a => ({ ...a, events: denied ? [] : a.events, pending: false, denied, error: error.message }));
      } }
      finally { inFlight = false; }
    };
    load(); const timer = window.setInterval(load, 4000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [user, organization, revision, clearPrivate, expire, securityPollingPaused, authLoading]);

  useEffect(() => {
    if (!user || authLoading || securityPollingPaused) return;
    const controller = new AbortController(); let deniedStop = false;
    const load = async () => {
      if (deniedStop || controller.signal.aborted) return;
      try {
        await getIncidents(controller.signal);
        if (!controller.signal.aborted && currentUser.current === user) setCanReadIncidents(true);
      } catch (error) {
        if (controller.signal.aborted || currentUser.current !== user) return;
        if (error.status === 401) expire();
        if (error.status === 403 || error.status === 404) { deniedStop = true; setCanReadIncidents(false); }
      }
    };
    load();
    const timer = window.setInterval(load, 20000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [user, organization, revision, authLoading, securityPollingPaused, expire]);

  const permissions = [audit.loaded && !audit.denied && "audit.read", canReadIncidents && "incidents.read"].filter(Boolean);
  const value = { user, permissions, restoring, observeSession, role: user?.role || null, email: user?.email || "", organization, securityPollingPaused, setSecurityPollingPaused, authLoading, authError, signIn, signOut, switchWorkspace, expire, sessionError: authError, audit, refreshAudit, newEvents, clearNewEvents, active: Boolean(user) };
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
export function useAuditView() {
  const { role, user, audit, authError, refreshAudit, newEvents, clearNewEvents } = useWorkspace();
  const allowed = Boolean(user && !audit.denied && (role === "admin" || audit.loaded));
  const available = allowed && audit.loaded && !audit.error;
  return { available, canRefresh: allowed, pending: Boolean(user && !authError && !audit.error && (!audit.loaded || audit.pending)), error: allowed ? authError || audit.error : "", events: available ? audit.events : [], refresh: refreshAudit, newEvents: allowed ? newEvents : [], clearNewEvents, lastUpdated: audit.lastUpdated };
}
