import CombinedRiskCard from "./CombinedRiskCard";

/** Compatibility wrapper: only renders backend-supplied Combined Risk metadata. */
export default function CombinedRiskBanner({ security, modelResponses }) {
  if (security) return <CombinedRiskCard security={security} title="Combined Risk decision" />;
  if (Array.isArray(modelResponses) && modelResponses.length) return null;
  return <section className="panel p-4" aria-label="Combined risk status"><h3 className="text-sm font-semibold text-main">Combined Risk</h3><p className="mt-1 text-xs text-muted">No backend Combined Risk response has been supplied in this view. Individual model scores are never combined in the browser.</p></section>;
}
