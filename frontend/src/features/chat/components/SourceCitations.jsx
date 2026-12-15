import { FileText } from "lucide-react";
import { safeText } from "../../../utils/sanitize";

/**
 * Task 06: Source Citation Visualization.
 * Renders ONLY backend-returned source fields (id, title, optional page/chunk/snippet
 * if explicitly supplied by backend). Never fabricates missing citation fields.
 */
export default function SourceCitations({ sources }) {
  if (!Array.isArray(sources) || sources.length === 0) return null;

  return (
    <div className="mt-3 border-t border-ui pt-2.5" aria-label="Source citations">
      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
        Authorized Sources ({sources.length})
      </p>
      <ul className="space-y-1.5">
        {sources.map((source, idx) => {
          const title = safeText(source?.title || source?.id, `Source ${idx + 1}`);
          const id = source?.id ? safeText(source.id, "") : "";
          return (
            <li
              key={id || `${title}-${idx}`}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-ui bg-[var(--panel)] px-2.5 py-1.5 text-[10px] text-muted"
            >
              <FileText size={12} className="shrink-0 accent-text" />
              <span className="font-medium text-main">{title}</span>
              {id && id !== title && <span className="text-[9px] text-subtle">ID: {id}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
