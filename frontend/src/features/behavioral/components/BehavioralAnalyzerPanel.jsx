import { Activity, ShieldCheck } from "lucide-react";

/** Behavioral counters are derived and evaluated by the backend, not supplied by the browser. */
export default function BehavioralAnalyzerPanel() {
  return <section className="panel p-5" aria-label="Behavioral threat detection integration">
    <div className="mb-3 flex items-center gap-2.5"><div className="accent-soft rounded-xl p-2.5"><Activity size={19}/></div><div><h3 className="text-sm font-semibold text-main">Behavioral Threat Detection</h3><p className="text-[11px] text-muted">Server-derived activity signals · advisory model</p></div></div>
    <div className="rounded-xl border border-ui bg-[var(--panel-2)] p-4"><p className="flex items-center gap-2 text-xs font-semibold text-main"><ShieldCheck size={15}/> Browser-supplied counters disabled</p><p className="mt-2 text-[11px] leading-5 text-muted">Request counts, failed logins, denied requests and document-access activity are derived by the backend from trusted server events. This frontend does not accept manually entered counters or present a client-generated behavioral score as a real detection.</p><p className="mt-2 text-[10px] text-subtle">See the five-model dashboard above for the backend-reported Behavioral service configuration and health probe.</p></div>
  </section>;
}
