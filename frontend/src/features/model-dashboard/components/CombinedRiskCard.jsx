import StatusPill from "../../../components/StatusPill";
import { safeText } from "../../../utils/sanitize";
import {
  combinedRiskDisplayDecision,
  hasUnavailableMandatoryModel,
  isCombinedRiskValid,
} from "../../../utils/combinedRisk";

const modelText = {
  injection_jailbreak: "Injection & Jailbreak",
  phishing: "Phishing",
  behavioral: "Behavioral",
  dlp: "DLP",
  document_rag: "Document & RAG",
};

export default function CombinedRiskCard({ security, warnings = [], code = null, title = "Combined security inspection" }) {
  if ((!security || typeof security !== "object") && !warnings.length && !code) return null;

  const valid = isCombinedRiskValid(security);
  const unavailableMandatory = valid && hasUnavailableMandatoryModel(security);
  const decision = combinedRiskDisplayDecision(security);

  return <details className="mt-3 rounded-xl border border-ui bg-[var(--panel-2)] p-3">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[10px] text-muted" aria-label="Security Details">
      <span className="font-medium text-main">Security Details</span>
      <StatusPill value={decision}/>
    </summary>
    <section className="mt-3" aria-label={title}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[11px] font-semibold text-main">{title}</h4>
        {valid && <span className="text-[10px] text-muted">Backend inspection · schema {security.schemaVersion}</span>}
      </div>
      {code && <p className="mb-2 text-[10px] text-muted">Response code: {safeText(code)}</p>}
      {warnings.map((warning, index) => <p key={`${warning.stage}-${index}`} className="mb-2 text-[10px] text-amber-400">
        {safeText(warning.stage)} scanner warning{warning.threats.length ? ` · ${warning.threats.map(safeText).join(", ")}` : ""}
      </p>)}
      {!valid && <p role="alert" className="mt-2 text-[10px] font-semibold text-amber-400">Inspection metadata is missing or invalid. Do not treat this result as safe or authorized.</p>}
      {unavailableMandatory && <p role="alert" className="mt-2 text-[10px] font-semibold text-red-400">A mandatory inspection stage is unavailable. This result must not be treated as safe or authorized.</p>}
      {valid && <div className="mt-3 space-y-2">{security.stages.map((stage, index) => <div key={`${stage.stage}-${index}`} className="rounded-lg border border-ui bg-[var(--panel)] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] font-semibold uppercase text-main">{safeText(stage.stage)} stage</span><span className="text-[10px] text-muted">{safeText(stage.reason)} · {safeText(stage.decision)}</span></div>
        {stage.models.map(model => <div key={`${stage.stage}-${model.modelId}`} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-ui pt-2 text-[10px]">
          <span className="font-medium text-main">{modelText[model.modelId] || safeText(model.modelId)} <span className="text-subtle">({model.mandatory ? "mandatory" : "advisory"})</span></span>
          <span className={model.status === "ok" ? "text-muted" : model.mandatory ? "text-red-400" : "text-amber-400"}>{safeText(model.status)}</span>
          <span className="text-muted">{Number.isFinite(model.riskScore) ? `Risk ${model.riskScore}/100` : "No score"}</span>
          {model.modelVersion && <span className="text-subtle">v{safeText(model.modelVersion)}</span>}
          {Number.isFinite(model.latencyMs) && <span className="text-subtle">{model.latencyMs.toFixed(1)} ms</span>}
          {Array.isArray(model.findings) && model.findings.length > 0 && <span className="w-full text-amber-400">{model.findings.map(f => `${safeText(f.type)} (${Math.round(f.confidence * 100)}%)`).join(", ")}</span>}
        </div>)}
      </div>)}</div>}
    </section>
  </details>;
}
