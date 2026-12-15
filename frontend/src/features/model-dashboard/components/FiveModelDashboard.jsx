import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { getFiveModelStatuses } from "../../../services/modelApi";
import StatusPill from "../../../components/StatusPill";
import { useWorkspace } from "../../../state/AuthWorkspace";

const statusLabels = { ready: "READY · CONTRACT PROBE", unconfigured: "UNCONFIGURED", unavailable: "UNAVAILABLE" };
export default function FiveModelDashboard() {
  const { expire } = useWorkspace();
  const [models, setModels] = useState([]); const [error, setError] = useState(""); const [loading, setLoading] = useState(false);
  const refresh = useCallback(async (signal) => {
    setLoading(true); setError(""); setModels([]);
    try { const values = await getFiveModelStatuses(signal); if (!signal?.aborted) setModels(values); }
    catch (failure) { if (!signal?.aborted) { if (failure.status === 401) expire(); setError(failure.message || "Could not load model health."); } }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [expire]);
  useEffect(() => { const controller = new AbortController(); refresh(controller.signal); return () => controller.abort(); }, [refresh]);
  return <section className="panel p-5" aria-label="Five AI model status">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold text-main">Five-model team dashboard</h3><p className="mt-1 text-[10px] text-muted">Configuration and synthetic Contract 1.0 health probes from the authenticated backend. Readiness is not a quality or deployment certification.</p></div><button type="button" onClick={()=>refresh()} disabled={loading} className="panel-soft flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] disabled:opacity-40"><RefreshCw size={12} className={loading?"animate-spin":""}/> Refresh</button></div>
    {loading && <p role="status" className="mb-3 text-xs text-muted">Checking model readiness?</p>}
    {error && <p role="alert" className="mb-3 text-xs text-red-400">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{models.map(model => <article key={model.model_id} className="rounded-xl border border-ui bg-[var(--panel-2)] p-3"><p className="text-[11px] font-semibold text-main">{model.label || model.model_id}</p><p className="mt-1 text-[9px] text-subtle">{model.mandatory === true ? "Mandatory stage" : model.mandatory === false ? "Advisory stage" : "Requirement unknown"}</p><div className="mt-3"><StatusPill value={statusLabels[model.status] || model.status?.toUpperCase() || "UNKNOWN"}/></div><p className="mt-2 text-[9px] text-muted">Configured: {model.configured ? "Yes" : "No"}</p>{model.model_version && <p className="mt-1 break-all text-[9px] text-muted">Version: {model.model_version}</p>}{Number.isFinite(model.latency_ms) && <p className="mt-1 text-[9px] text-muted">Probe latency: {model.latency_ms.toFixed(1)} ms</p>}</article>)}</div>
    {!models.length && !loading && !error && <p className="text-xs text-muted">No model status was returned.</p>}
  </section>;
}
