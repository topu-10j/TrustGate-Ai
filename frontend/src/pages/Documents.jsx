import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, RefreshCw, Search } from "lucide-react";
import PageHeader from "../components/PageHeader";
import { getReadableDocuments } from "../services/api";
import { useWorkspace } from "../state/AuthWorkspace";
export default function Documents() {
  const { expire, organization } = useWorkspace();
  const listRequest = useRef(null);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const refresh = useCallback(async () => {
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    setBusy(true);
    setError("");
    try {
      const list = await getReadableDocuments(request.signal);
      if (!request.signal.aborted) setRows(list);
    } catch (e) {
      if (request.signal.aborted) return;
      if (e.status === 401) expire();
      setError(e.message);
    } finally {
      if (listRequest.current === request) { listRequest.current = null; setBusy(false); }
    }
  }, [expire, organization]);
  useEffect(() => {
    refresh();
    return () => { listRequest.current?.abort(); listRequest.current = null; };
  }, [refresh]);
  const filtered = rows.filter(d => `${d.title || ""} ${d.originalName || d.filename || ""} ${d.accessLevel || ""}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="mx-auto max-w-6xl"><PageHeader eyebrow="AUTHORIZED KNOWLEDGE" title="Documents" description="Documents available to your signed-in role." action={<button onClick={refresh} disabled={busy} className="panel-soft flex items-center gap-2 rounded-lg px-3 py-2 text-xs"><RefreshCw size={14} className={busy ? "animate-spin" : ""}/> Refresh</button>}/>{error && <p role="alert" className="mb-4 rounded-lg border border-red-500/30 p-3 text-xs text-red-400">{error}</p>}<section className="panel p-5"><div className="input-ui mb-4 flex items-center gap-2 rounded-lg px-3 py-2"><Search size={14}/><input aria-label="Search accessible documents" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search accessible documents" className="min-w-0 flex-1 bg-transparent text-xs outline-none"/></div>{busy && !rows.length && <p role="status" className="py-6 text-center text-xs text-muted">Loading documents…</p>}<div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead><tr className="border-b border-ui text-[10px] uppercase text-subtle"><th className="pb-3">Document</th><th className="pb-3">Access</th><th className="pb-3">Status</th><th className="pb-3">Updated</th></tr></thead><tbody>{filtered.map(d => <tr key={d.id || d.filename} className="border-b border-ui"><td className="py-3"><span className="flex items-center gap-2 text-main"><FileText size={15}/>{d.title || d.originalName || d.filename}</span></td><td className="py-3 text-muted">{d.accessLevel || "Available"}</td><td className="py-3 text-muted">{d.scanStatus || d.status || "—"}</td><td className="py-3 text-muted">{d.updatedAt ? new Date(d.updatedAt).toLocaleString() : "—"}</td></tr>)}</tbody></table></div>{!busy && !error && !filtered.length && <p className="py-8 text-center text-xs text-muted">No accessible documents match.</p>}</section></div>;
}
