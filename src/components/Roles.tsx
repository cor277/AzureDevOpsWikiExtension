import * as React from "react";
import { Button } from "azure-devops-ui/Button";
import { PageDoc } from "../services/models";
import { PageRoles } from "../services/roles";
import { Modal } from "./Modal";
import { timeAgo } from "./util";
import { t } from "../i18n";

const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const formatDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d).toLocaleDateString() : iso;
};

export const isOverdue = (roles: Pick<PageRoles, "reviewer" | "reviewDue" | "reviewDone">) =>
  !!roles.reviewer && !!roles.reviewDue && !roles.reviewDone && roles.reviewDue < today();

/** Owner / reviewer / approvers of the page, with the review actions. */
export function PageRolesBar(props: {
  roles: PageRoles;
  isAdmin: boolean;
  isReviewer: boolean;
  onEdit: () => void;
  onReviewDone: (done: boolean) => Promise<void>;
}) {
  const r = props.roles;
  const [busy, setBusy] = React.useState(false);
  const run = async (done: boolean) => {
    setBusy(true);
    try {
      await props.onReviewDone(done);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wr-roles">
      <span>
        <span className="wr-roles-label">{t("rolesOwner")}:</span> {r.owner || t("rolesNone")}
        {r.ownerSource === "lastAuthor" && <span className="wr-roles-note"> ({t("rolesLastAuthor")})</span>}
      </span>
      <span>
        <span className="wr-roles-label">{t("rolesReviewer")}:</span> {r.reviewer || t("rolesNone")}
        {r.reviewer && r.reviewDue && (
          <span className={isOverdue(r) ? "wr-roles-overdue" : "wr-roles-note"}>
            {" "}
            · {t("rolesDue", { date: formatDate(r.reviewDue) })}
            {isOverdue(r) ? ` · ${t("rolesOverdue")}` : ""}
          </span>
        )}
      </span>
      <span>
        <span className="wr-roles-label">{t("rolesApprovers")}:</span> {r.approvers.length ? r.approvers.join(", ") : t("rolesNone")}
        {r.approvers.length > 1 && <span className="wr-roles-note"> ({t("rolesRequired", { n: r.requiredApprovals })})</span>}
      </span>
      {r.reviewer && r.reviewDone && (
        <span className="wr-pill wr-pill-applied">{t("rolesReviewDone", { name: r.reviewDone.by.name, when: timeAgo(r.reviewDone.at) })}</span>
      )}
      <div className="wr-spacer" />
      {r.reviewer && (props.isReviewer || props.isAdmin) && (
        <Button
          text={r.reviewDone ? t("reviewReopen") : t("reviewComplete")}
          iconProps={{ iconName: r.reviewDone ? "Undo" : "CheckMark" }}
          subtle={!!r.reviewDone}
          primary={!r.reviewDone && props.isReviewer}
          disabled={busy}
          onClick={() => run(!r.reviewDone)}
        />
      )}
      {props.isAdmin && <Button text={t("rolesEdit")} iconProps={{ iconName: "People" }} subtle onClick={props.onEdit} />}
    </div>
  );
}

export interface PageRolesValue {
  owner: string;
  reviewer: string;
  reviewDue: string;
  approvers: string[];
  requiredApprovals?: number;
}

/** Page-level overrides of the roles (administrators only). */
export function PageRolesDialog(props: {
  page: string;
  current: PageDoc | undefined;
  /** Values the page would get from the rules (shown as placeholders). */
  inherited: PageRoles;
  onSave: (v: PageRolesValue) => Promise<void>;
  onClose: () => void;
}) {
  const c = props.current;
  const [owner, setOwner] = React.useState(c?.owner || "");
  const [reviewer, setReviewer] = React.useState(c?.reviewer || "");
  const [due, setDue] = React.useState(c?.reviewDue || "");
  const [approvers, setApprovers] = React.useState((c?.approvers || []).join("\n"));
  const [required, setRequired] = React.useState(c?.requiredApprovals ? String(c.requiredApprovals) : "");
  const [busy, setBusy] = React.useState(false);
  const inh = props.inherited;
  const save = async () => {
    setBusy(true);
    try {
      await props.onSave({
        owner: owner.trim(),
        reviewer: reviewer.trim(),
        reviewDue: reviewer.trim() ? due : "",
        approvers: approvers
          .split(/[\n,;]/)
          .map(x => x.trim())
          .filter(Boolean),
        requiredApprovals: parseInt(required, 10) > 0 ? parseInt(required, 10) : undefined
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={t("pageRolesTitle", { page: props.page })}
      onClose={props.onClose}
      footer={
        <>
          <Button text={t("save")} primary disabled={busy} onClick={save} />
          <Button text={t("cancel")} onClick={props.onClose} />
        </>
      }
    >
      <p className="wr-meta">{t("pageRolesHint")}</p>
      <label className="wr-label">{t("rolesOwner")}</label>
      <input value={owner} placeholder={c?.owner ? "" : inh.owner} onChange={e => setOwner(e.target.value)} />
      <label className="wr-label">{t("rolesReviewer")}</label>
      <input value={reviewer} placeholder={c?.reviewer ? "" : inh.reviewer} onChange={e => setReviewer(e.target.value)} />
      <label className="wr-label">{t("rolesDueDate")}</label>
      <input type="date" value={due} disabled={!reviewer.trim()} onChange={e => setDue(e.target.value)} />
      <label className="wr-label">{t("rolesApproversField")}</label>
      <textarea rows={3} value={approvers} placeholder={c?.approvers?.length ? "" : inh.approvers.join("\n")} onChange={e => setApprovers(e.target.value)} />
      <label className="wr-label">{t("rolesRequiredField")}</label>
      <input type="number" min={1} max={20} value={required} placeholder={String(inh.requiredApprovals)} onChange={e => setRequired(e.target.value)} />
    </Modal>
  );
}
