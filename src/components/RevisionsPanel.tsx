import * as React from "react";
import { Button } from "azure-devops-ui/Button";
import { Revision, ReviewSettings, RevisionStatus, UserRef } from "../services/models";
import { approvalCount, canVote, isApproved, requiredApprovals } from "../services/revisionLogic";
import { PageRoles } from "../services/roles";
import { Avatar } from "./Avatar";
import { DiffView } from "./DiffView";
import { ReplyThread } from "./ReplyThread";
import { timeAgo } from "./util";
import { StringKey, t } from "../i18n";
import { WorkItemLinks } from "./WorkItemBadge";

const STATUS_KEY: Record<RevisionStatus, StringKey> = {
  pending: "statusPending",
  accepted: "statusAccepted",
  applied: "statusApplied",
  rejected: "statusRejected",
  withdrawn: "statusWithdrawn",
  conflict: "statusConflict"
};
const statusLabel = (s: RevisionStatus) => t(STATUS_KEY[s] || "statusPending");
const isOpen = (r: Revision) => r.status === "pending" || r.status === "accepted";

export interface RevisionsPanelProps {
  revisions: Revision[];
  settings: ReviewSettings;
  me: UserRef;
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
  onVote: (r: Revision, vote: "approved" | "rejected" | undefined) => Promise<void>;
  onApply: (r: Revision) => Promise<void>;
  onWithdraw: (r: Revision) => Promise<void>;
  onCloseRejected: (r: Revision) => Promise<void>;
  onReply: (r: Revision, text: string) => Promise<void>;
  /** Generated page: approved revisions are accepted, never applied. */
  generated: boolean;
  /** Roles of the page (undefined while loading: legacy rules). */
  roles?: PageRoles;
  syncErrors: Record<string, string>;
  boardEnabled: boolean;
  workItemHref: (id: number) => string;
}

export function RevisionsPanel(props: RevisionsPanelProps) {
  const [filter, setFilter] = React.useState<"pending" | "closed" | "all">("pending");
  const list = props.revisions.filter(r => filter === "all" || (filter === "pending" ? isOpen(r) : !isOpen(r)));

  // a deep link / click may select a revision hidden by the filter
  React.useEffect(() => {
    if (props.selectedId && props.revisions.some(r => r.id === props.selectedId) && !list.some(r => r.id === props.selectedId)) setFilter("all");
  }, [props.selectedId, props.revisions]);

  return (
    <div className="wr-panel-content">
      <div className="wr-panel-toolbar">
        <select value={filter} onChange={e => setFilter(e.target.value as any)} aria-label={t("revisionsFilter")}>
          <option value="pending">{t("filterPending")}</option>
          <option value="closed">{t("filterClosed")}</option>
          <option value="all">{t("filterAll")}</option>
        </select>
      </div>

      {list.length === 0 && (
        <div className="wr-empty">
          {t(filter === "pending" ? "noRevisionsPending" : filter === "closed" ? "noRevisionsClosed" : "noRevisions")}
          <br />
          {t("revisionsHint")}
        </div>
      )}

      {list.map(r => (
        <RevisionCard key={r.id} {...props} revision={r} selected={r.id === props.selectedId} />
      ))}
    </div>
  );
}

function RevisionCard(props: RevisionsPanelProps & { revision: Revision; selected: boolean }) {
  const r = props.revision;
  const [busy, setBusy] = React.useState(false);
  const [expanded, setExpanded] = React.useState(r.type === "replace");
  const myVote = r.votes.find(v => v.user.id === props.me.id);
  const approved = isApproved(r, props.settings, props.roles);
  const needed = requiredApprovals(props.settings, props.roles);
  const mayVote = canVote(r, props.settings, props.me, props.roles);
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={"wr-card" + (props.selected ? " wr-card-selected" : "") + (!isOpen(r) ? " wr-card-resolved" : "")}
      data-card={r.id}
      onClick={() => props.onSelect(r.id)}
    >
      <div className="wr-rev-head">
        <span className="wr-rev-title">{r.title}</span>
        <span className={`wr-pill wr-pill-${r.status}${r.recepita ? " wr-pill-applied" : ""}`}>
          {r.status === "applied" && r.recepita ? t("statusRecepita") : statusLabel(r.status)}
        </span>
      </div>
      <div className="wr-reply">
        <Avatar user={r.author} />
        <div className="wr-reply-body">
          <div className="wr-meta">
            <strong>{r.author.name}</strong> · {timeAgo(r.createdAt)} · {r.type === "page" ? t("typePage") : t("typeText")}
          </div>
          {r.description && <div className="wr-text">{r.description}</div>}
        </div>
      </div>

      {r.type === "replace" ? (
        <DiffView before={r.originalText || ""} after={r.proposedText || ""} mode="words" />
      ) : expanded ? (
        <DiffView before={r.baseContent || ""} after={r.proposedContent || ""} mode="lines" />
      ) : (
        <button className="wr-link" onClick={e => { e.stopPropagation(); setExpanded(true); }}>{t("showDiff")}</button>
      )}

      {r.statusMessage && <div className="wr-warning">{r.statusMessage}</div>}

      <div className="wr-votes">
        <span className="wr-meta">
          {t("approvals", { count: approvalCount(r, props.settings, props.roles), needed })}
        </span>
        {r.votes.map(v => (
          <span key={v.user.id} className={`wr-vote wr-vote-${v.vote}`} title={`${v.user.name}: ${v.vote === "approved" ? t("votedApproved") : t("votedRejected")}`}>
            <Avatar user={v.user} />
            {v.vote === "approved" ? "✓" : "✕"}
          </span>
        ))}
      </div>

      {r.status === "pending" && (
        <div className="wr-actions" onClick={e => e.stopPropagation()}>
          {mayVote && (
            <>
              <Button
                text={myVote?.vote === "approved" ? t("approvedMine") : t("approve")}
                primary={myVote?.vote !== "approved"}
                disabled={busy}
                onClick={run(() => props.onVote(r, myVote?.vote === "approved" ? undefined : "approved"))}
              />
              <Button
                text={myVote?.vote === "rejected" ? t("rejectedMine") : t("reject")}
                danger={myVote?.vote !== "rejected"}
                disabled={busy}
                onClick={run(() => props.onVote(r, myVote?.vote === "rejected" ? undefined : "rejected"))}
              />
            </>
          )}
          {approved && !props.generated && <Button text={t("applyToPage")} primary disabled={busy} onClick={run(() => props.onApply(r))} />}
          {r.author.id === props.me.id && <Button text={t("withdraw")} subtle disabled={busy} onClick={run(() => props.onWithdraw(r))} />}
          {r.author.id !== props.me.id && r.votes.some(v => v.vote === "rejected") && (
            <Button text={t("closeRejected")} subtle disabled={busy} onClick={run(() => props.onCloseRejected(r))} />
          )}
        </div>
      )}

      {r.status === "pending" && !mayVote && props.roles && props.roles.approvers.length > 0 && (
        <div className="wr-meta">{t("notApprover", { names: props.roles.approvers.join(", ") })}</div>
      )}
      {r.status === "accepted" && r.acceptedBy && (
        <div className="wr-meta">{t("acceptedBy", { name: r.acceptedBy.name, when: timeAgo(r.acceptedAt!) })}</div>
      )}
      {r.status === "applied" && r.recepita && <div className="wr-meta">{t("recepitaOn", { when: timeAgo(r.recepita) })}</div>}
      {r.status === "applied" && !r.recepita && r.appliedBy && (
        <div className="wr-meta">{t("appliedBy", { name: r.appliedBy.name, when: timeAgo(r.appliedAt!) })}</div>
      )}
      {(r.status === "rejected" || r.status === "withdrawn") && r.closedBy && (
        <div className="wr-meta">
          {t("closedBy", { status: statusLabel(r.status), name: r.closedBy.name, when: timeAgo(r.closedAt!) })}
        </div>
      )}

      <WorkItemLinks
        enabled={props.boardEnabled}
        open={isOpen(r)}
        workItemId={r.workItemId}
        pbiId={r.pbiId}
        error={props.syncErrors[r.id]}
        href={props.workItemHref}
      />
      <ReplyThread replies={r.replies} onReply={t => props.onReply(r, t)} placeholder={t("commentRevision")} />
    </div>
  );
}
