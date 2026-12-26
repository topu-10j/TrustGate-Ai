import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";

/**
 * Task 24 & Task 27: Accessible confirmation modal for sensitive incident mutations.
 */
export default function IncidentConfirmModal({ pendingAction, busy, error, onCancel, onConfirm }) {
  useEffect(() => {
    if (!pendingAction) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingAction, busy, onCancel]);

  if (!pendingAction) return null;

  const { item, nextStatus } = pendingAction;
  const label = nextStatus === "resolved" ? "Resolve" : "Acknowledge";

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="incident-confirm-title"
    >
      <div className="panel w-full max-w-md p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 id="incident-confirm-title" className="flex items-center gap-2 text-sm font-semibold text-main">
            <AlertTriangle size={16} className="text-amber-400" /> Confirm Incident Action
          </h3>
          <button type="button" aria-label="Close confirmation" disabled={busy} onClick={onCancel} className="text-muted">
            <X size={16} />
          </button>
        </div>
        <p className="text-xs leading-5 text-muted">
          Mark incident <strong className="text-main">#{item.id}</strong> ({item.title || item.type || "Security incident"}) as{" "}
          <strong className="text-main">{nextStatus}</strong>? This updates the authoritative server audit record.
        </p>
        {error && <p role="alert" className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-400">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className="panel-soft rounded-lg px-3 py-2 text-xs text-muted">
            Cancel
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className="accent-bg rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50">
            {busy ? "Updating…" : `Confirm ${label}`}
          </button>
        </div>
      </div>
    </div>
  );
}
