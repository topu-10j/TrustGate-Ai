import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
const Login = lazy(() => import("./pages/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const LiveMonitor = lazy(() => import("./pages/LiveMonitor"));
const AIAnalysis = lazy(() => import("./pages/AIAnalysis"));
const SecureChat = lazy(() => import("./pages/SecureChat"));
const FirewallLogs = lazy(() => import("./pages/FirewallLogs"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Settings = lazy(() => import("./pages/Settings"));
const AdminVault = lazy(() => import("./pages/AdminVault"));
const Documents = lazy(() => import("./pages/Documents"));
import { AuthWorkspace, useWorkspace } from "./state/AuthWorkspace";
import { canAccessRoute } from "./utils/authUtils";

function AppRoutes({ theme, setTheme }) {
  const { role, permissions, organization, email, restoring, authLoading, signOut } = useWorkspace();
  const logout = async () => { await signOut(); };
  if (restoring) return <div className="min-h-screen grid place-items-center app-bg"><p className="text-sm text-muted">Restoring secure session…</p></div>;
  return <div ref={node => { if (node) node.inert = Boolean(role && authLoading); }} aria-busy={authLoading}><Suspense fallback={<div className="min-h-[40vh] grid place-items-center"><p className="text-sm text-muted">Loading workspace page…</p></div>}><Routes>
    <Route path="/login" element={role ? <Navigate to="/" replace/> : <Login/>}/>
    <Route path="/*" element={role ? <Layout key={JSON.stringify([organization, email, role])} theme={theme} setTheme={setTheme} onLogout={logout}/> : <Navigate to="/login" replace/>}>
      <Route index element={<Dashboard/>}/>
      <Route path="monitor" element={<LiveMonitor/>}/>
      <Route path="analysis" element={<AIAnalysis/>}/>
      <Route path="chat" element={<SecureChat/>}/>
      <Route path="documents" element={<Documents/>}/>
      <Route path="logs" element={canAccessRoute(role, "/logs", permissions) ? <FirewallLogs/> : <p role="status">This page requires additional workspace permissions.</p>}/>
      <Route path="analytics" element={canAccessRoute(role, "/analytics", permissions) ? <Analytics/> : <p role="status">This page requires additional workspace permissions.</p>}/>
      <Route path="vault" element={canAccessRoute(role, "/vault", permissions) ? <AdminVault/> : <p role="status">This page requires additional workspace permissions.</p>}/>
      <Route path="settings" element={<Settings theme={theme} setTheme={setTheme}/>}/>
    </Route>
    <Route path="*" element={<Navigate to={role ? "/" : "/login"} replace/>}/>
  </Routes></Suspense></div>;
}
export default function App() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem("trustgate-theme") || "dark"; } catch { return "dark"; } });
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem("trustgate-theme", theme); } catch { /* storage unavailable */ } document.title = "TrustGate AI | Security Platform"; }, [theme]);
  return <AuthWorkspace><AppRoutes theme={theme} setTheme={setTheme}/></AuthWorkspace>;
}
