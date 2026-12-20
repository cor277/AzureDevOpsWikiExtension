import * as React from "react";
import { t } from "../i18n";

export interface WorkItemLinksProps {
  /** Board integration enabled in the project settings. */
  enabled: boolean;
  /** The item is still open (a missing task is then "being created"). */
  open: boolean;
  workItemId?: number;
  pbiId?: number;
  error?: string;
  /** URL of a work item, "" until the organization URL is known. */
  href: (id: number) => string;
}

/** Links to the Task and the page's parent work item of a comment / revision, or the sync state. */
export function WorkItemLinks(props: WorkItemLinksProps) {
  if (!props.enabled && !props.workItemId) return null;
  const link = (id: number, label: string) => {
    const url = props.href(id);
    return url ? (
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>
        {label} #{id}
      </a>
    ) : (
      <span>
        {label} #{id}
      </span>
    );
  };
  return (
    <div className="wr-wi-row" onClick={e => e.stopPropagation()}>
      <span className="wr-wi-icon" aria-hidden>
        ▣
      </span>
      {props.workItemId ? (
        <>
          {link(props.workItemId, t("wiTaskLink"))}
          {props.pbiId && <span className="wr-wi-sep">·</span>}
          {props.pbiId && link(props.pbiId, t("wiParentLink"))}
        </>
      ) : props.error ? (
        <span>{t("wiNotCreated")}</span>
      ) : props.open ? (
        <span className="wr-wi-pending">{t("wiCreating")}</span>
      ) : (
        <span className="wr-wi-pending">{t("wiNone")}</span>
      )}
      {props.error && <div className="wr-wi-error-text">⚠ {t("wiSyncError", { error: props.error })}</div>}
    </div>
  );
}
