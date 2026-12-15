import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getCurrentUser, getAuditEvents, login as apiLogin, logout as apiLogout, switchOrganization as apiSwitchOrganization, IS_MOCK_MODE } from "../services/api";

const WorkspaceContext = createContext(null);
export const roleLabels = { intern: "Intern", employee: "Employee", admin: "Admin" };
export function useWorkspace() { return useContext(WorkspaceContext); }

function stableEventKey(event) { return event.id ? String(event.id) : [event.timestamp, event.role, event.decision, event.reasonCode].join("|"); }
function normalizeUser(user) { if (!user || typeof user.role !== "string" || !/^[a-z][a-z0-9_-]{0,31}$/.test(user.role)) throw new Error("Backend returned an invalid user role."); return user; }

export function AuthWorkspace({ children }) {
  const [user, setUser] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [securityPollingPaused, setSecurityPollingPaused] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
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
    setNewEvents([]); knownAuditKeys.current = new Set(); firstAuditLoad.current = false;
  }, []);
  const restore = useCallback(async (signal) => {
    try { const data = await getCurrentUser(signal); if (!signal?.aborted) { setUser(normalizeUser(data?.user)); setOrganization(IS_MOCK_MODE ? "test-fixture" : data?.organization || "default"); } }
    catch (error) {
      if (signal?.aborted) return;
      if (error.status === 401) { try { await apiLogout(signal); } catch { /* clear stale cookie best-effort */ } }
      else setAuthError(error.message);
    } finally { if (!signal?.aborted) setAuthLoading(false); }
  }, []);
  useEffect(() => { const controller = new AbortController(); restore(controller.signal); return () => controller.abort(); }, [restore]);

  const signIn = useCallback(async (email, password, verification, organizationSlug) => {
    setAuthError(""); setAuthLoading(true); clearPrivate();
    try {
      const data = await apiLogin(email, password, verification, organizationSlug);
      setUser(normalizeUser(data?.user)); setOrganization(IS_MOCK_MODE ? "test-fixture" : data?.organization || organizationSlug || "default");
      return data.user;
    } catch (error) { setUser(null); setOrganization(null); setAuthError(error.message); throw error; }
    finally { setAuthLoading(false); }
  }, [clearPrivate]);
  const switchWorkspace = useCallback(async (organizationSlug, password, verification) => {
    setAuthError(""); setAuthLoading(true);
    try {
      const data = await apiSwitchOrganization(organizationSlug, password, verification);
      setUser(normalizeUser(data?.user)); setOrganization(data?.organization || organizationSlug);
      clearPrivate();
      return data;
    } finally { setAuthLoading(false); }
  }, [clearPrivate]);
  const signOut = useCallback(async () => {
    setAuthLoading(true);
    try { await apiLogout(); setAuthError(""); }
    catch (error) { setAuthError(error.status === 401 ? "Session already expired." : `Could not confirm server sign-out: ${error.message}`); }
    finally { setUser(null); setOrganization(null); setSecurityPollingPaused(false); clearPrivate(); setAuthLoading(false); }
  }, [clearPrivate]);
  const expire = useCallback(() => { setUser(null); setOrganization(null); setSecurityPollingPaused(false); clearPrivate(); setAuthError("Your session expired. Please sign in again."); }, [clearPrivate]);

  useEffect(() => {
    if (user?.role !== "admin") { clearPrivate(); return; }
    if (securityPollingPaused) return;
    const controller = new AbortController(); let inFlight = false;
    const load = async () => {
      if (inFlight || controller.signal.aborted) return; inFlight = true;
      setAudit((a) => ({ ...a, pending: !a.loaded, error: "" }));
      try {
        const events = await getAuditEvents(controller.signal); if (controller.signal.aborted) return;
        const keys = new Set(events.map(stableEventKey));
        if (firstAuditLoad.current) { const incoming = events.filter(e => !knownAuditKeys.current.has(stableEventKey(e))); if (incoming.length) setNewEvents(a => [...incoming, ...a].slice(0, 30)); }
        knownAuditKeys.current = keys; firstAuditLoad.current = true;
        setAudit({ events, pending: false, loaded: true, error: "", lastUpdated: new Date().toISOString() });
      } catch (error) { if (controller.signal.aborted) return; if (error.status === 401) expire(); else setAudit(a => ({ ...a, pending: false, error: error.message })); }
      finally { inFlight = false; }
    };
    load(); const timer = window.setInterval(load, 4000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [user?.role, organization, revision, clearPrivate, expire, securityPollingPaused]);

  const value = { user, role: user?.role || null, email: user?.email || "", organization, securityPollingPaused, setSecurityPollingPaused, authLoading, authError, signIn, signOut, switchWorkspace, expire, sessionError: authError, audit, refreshAudit, newEvents, clearNewEvents, active: Boolean(user) };
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
export function useAuditView() {
  const { role, user, audit, authError, refreshAudit, newEvents, clearNewEvents } = useWorkspace();
  const available = role === "admin" && Boolean(user) && audit.loaded && !audit.error;
  return { available, canRefresh: role === "admin" && Boolean(user), pending: role === "admin" && !authError && !audit.error && (!audit.loaded || audit.pending), error: role === "admin" ? authError || audit.error : "", events: available ? audit.events : [], refresh: refreshAudit, newEvents: role === "admin" ? newEvents : [], clearNewEvents, lastUpdated: audit.lastUpdated };
}
