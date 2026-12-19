import * as React from "react";
import { t } from "../i18n";

/** Link to the work item of a comment / revision, plus a discreet sync warning. */
export function WorkItemBadge(props: { id?: number; error?: string; onOpen: (id: number) => void }) {
  if (!props.id && !props.error) return null;
  return (
    <span className="wr-wi" onClick={e => e.stopPropagation()}>
      {props.id && (
        <button className="wr-link" title={t("workItem")} onClick={() => props.onOpen(props.id!)}>
          #{props.id}
        </button>
      )}
      {props.error && (
        <span className="wr-wi-error" title={t("wiSyncError", { error: props.error })} aria-label={t("wiSyncErrorShort")}>
          ⚠
        </span>
      )}
    </span>
  );
}
