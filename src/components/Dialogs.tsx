import * as React from "react";
import { Button } from "azure-devops-ui/Button";
import { PageRule, ReviewSettings, WorkItemSettings } from "../services/models";
import { contextAt, occurrenceIndexes } from "../services/revisionLogic";
import { DiffView } from "./DiffView";
import { Modal } from "./Modal";
import { t } from "../i18n";

export interface SuggestResult {
  title: string;
  description: string;
  originalText: string;
  proposedText: string;
  contextBefore: string;
  contextAfter: string;
}

/** Dialog to propose replacing a snippet of the page (inline tracked change). */
export function SuggestDialog(props: {
  source: string;
  selection: string;
  /** Which occurrence of the selected text was selected in the rendered page (0-based). */
  occurrence: number;
  onSubmit: (r: SuggestResult) => Promise<void>;
  onClose: () => void;
}) {
  const [original, setOriginal] = React.useState(props.selection);
  const [proposed, setProposed] = React.useState(props.selection);
  const [occ, setOcc] = React.useState(props.occurrence);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const indexes = occurrenceIndexes(props.source, original);
  const count = indexes.length;
  const current = Math.min(Math.max(occ, 0), Math.max(count - 1, 0));
  const at = indexes[current];
  const valid = count > 0 && proposed !== original;

  const submit = async () => {
    setBusy(true);
    try {
      await props.onSubmit({
        title: title.trim() || defaultTitle(original, proposed),
        description: description.trim(),
        originalText: original,
        proposedText: proposed,
        ...(count > 1 ? contextAt(props.source, at, original.length) : { contextBefore: "", contextAfter: "" })
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t("suggestTitle")}
      onClose={props.onClose}
      wide
      footer={
        <>
          <Button text={t("submitForApproval")} primary disabled={!valid || busy} onClick={submit} />
          <Button text={t("cancel")} onClick={props.onClose} />
        </>
      }
    >
      <label className="wr-label">{t("originalText")}</label>
      <textarea rows={3} value={original} onChange={e => setOriginal(e.target.value)} />
      {count === 0 && (
        <div className="wr-warning">
          {t("textNotFound")}
        </div>
      )}
      {count > 1 && (
        <div className="wr-occurrence">
          <div className="wr-occurrence-nav">
            <span>{t("occurrenceInfo", { count, n: current + 1 })}</span>
            <button className="wr-icon-btn" disabled={current === 0} onClick={() => setOcc(current - 1)} aria-label={t("prevOccurrence")}>◀</button>
            <button className="wr-icon-btn" disabled={current === count - 1} onClick={() => setOcc(current + 1)} aria-label={t("nextOccurrence")}>▶</button>
          </div>
          <div className="wr-context">
            …{props.source.slice(Math.max(0, at - 80), at)}
            <mark className="wr-mark">{original}</mark>
            {props.source.slice(at + original.length, at + original.length + 80)}…
          </div>
        </div>
      )}
      {count === 0 && (
        <details className="wr-source">
          <summary>{t("showSource")}</summary>
          <pre>{props.source}</pre>
        </details>
      )}
      <label className="wr-label">{t("proposedText")}</label>
      <textarea rows={4} value={proposed} onChange={e => setProposed(e.target.value)} autoFocus />
      <label className="wr-label">{t("previewChanges")}</label>
      <DiffView before={original} after={proposed} mode="words" />
      <label className="wr-label">{t("titleOptional")}</label>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder={defaultTitle(original, proposed)} />
      <label className="wr-label">{t("reasonOptional")}</label>
      <textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} />
    </Modal>
  );
}

function defaultTitle(original: string, proposed: string) {
  const o = original.trim().replace(/\s+/g, " ");
  if (!proposed.trim()) return t("defaultTitleDelete", { text: truncate(o) });
  return t("defaultTitleEdit", { text: truncate(o) });
}

function truncate(s: string, n = 40) {
  return s.length > n ? s.slice(0, n) + "…" : s;
}

const linesOf = (text: string) =>
  text
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

/** "/prefix => owner=a; reviewer=b; approvers=a, c; required=2" (or the 1.1 form "/prefix => owner-email"). */
export function parseRules(text: string): PageRule[] {
  const out: PageRule[] = [];
  for (const l of linesOf(text)) {
    const i = l.indexOf("=>");
    if (i < 0) continue;
    let prefix = l.slice(0, i).trim();
    if (!prefix) continue;
    if (!prefix.startsWith("/")) prefix = "/" + prefix;
    const right = l.slice(i + 2).trim();
    const rule: PageRule = { prefix };
    if (!right.includes("=")) {
      if (right) rule.owner = right;
    } else {
      for (const part of right.split(";")) {
        const j = part.indexOf("=");
        if (j < 0) continue;
        const k = part.slice(0, j).trim().toLowerCase();
        const v = part.slice(j + 1).trim();
        if (!v) continue;
        if (k === "owner") rule.owner = v;
        else if (k === "reviewer") rule.reviewer = v;
        else if (k === "approvers") rule.approvers = v.split(",").map(x => x.trim()).filter(Boolean);
        else if (k === "required" && parseInt(v, 10) > 0) rule.requiredApprovals = parseInt(v, 10);
      }
    }
    if (rule.owner || rule.reviewer || rule.approvers || rule.requiredApprovals) out.push(rule);
  }
  return out;
}

export function rulesText(rules: PageRule[]): string {
  return rules
    .map(r => {
      const parts: string[] = [];
      if (r.owner) parts.push(`owner=${r.owner}`);
      if (r.reviewer) parts.push(`reviewer=${r.reviewer}`);
      if (r.approvers && r.approvers.length) parts.push(`approvers=${r.approvers.join(", ")}`);
      if (r.requiredApprovals) parts.push(`required=${r.requiredApprovals}`);
      return `${r.prefix} => ${parts.join("; ")}`;
    })
    .join("\n");
}

export function SettingsDialog(props: { settings: ReviewSettings; onSave: (s: ReviewSettings) => Promise<void>; onClose: () => void }) {
  const [s, setS] = React.useState(props.settings);
  const [prefixes, setPrefixes] = React.useState(props.settings.generatedPrefixes.join("\n"));
  const [rules, setRules] = React.useState(rulesText(props.settings.roles.rules));
  const [defaultOwner, setDefaultOwner] = React.useState(props.settings.roles.defaultOwner);
  const [busy, setBusy] = React.useState(false);
  const w = s.workItems;
  const setW = (patch: Partial<WorkItemSettings>) => setS({ ...s, workItems: { ...w, ...patch } });
  const text = (label: string, key: "parentType" | "taskType" | "team" | "areaPath" | "iterationPath" | "iterationFilter", placeholder?: string) => (
    <>
      <label className="wr-label">{label}</label>
      <input value={w[key]} placeholder={placeholder} disabled={!w.enabled} onChange={e => setW({ [key]: e.target.value } as Partial<WorkItemSettings>)} />
    </>
  );
  return (
    <Modal
      title={t("settingsTitle")}
      onClose={props.onClose}
      wide
      footer={
        <>
          <Button
            text={t("save")}
            primary
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await props.onSave({
                  ...s,
                  generatedPrefixes: linesOf(prefixes).map(p => (p.startsWith("/") ? p : "/" + p)),
                  workItems: w,
                  roles: { defaultOwner: defaultOwner.trim(), rules: parseRules(rules) }
                });
              } finally {
                setBusy(false);
              }
            }}
          />
          <Button text={t("cancel")} onClick={props.onClose} />
        </>
      }
    >
      <h3 className="wr-section">{t("settingsGeneral")}</h3>
      <label className="wr-label">{t("requiredApprovals")}</label>
      <input
        type="number"
        min={1}
        max={10}
        value={s.requiredApprovals}
        onChange={e => setS({ ...s, requiredApprovals: Math.max(1, parseInt(e.target.value, 10) || 1) })}
      />
      <label className="wr-check">
        <input type="checkbox" checked={s.allowSelfApproval} onChange={e => setS({ ...s, allowSelfApproval: e.target.checked })} />
        {t("allowSelfApproval")}
      </label>
      <label className="wr-check">
        <input type="checkbox" checked={s.autoApply} onChange={e => setS({ ...s, autoApply: e.target.checked })} />
        {t("autoApply")}
      </label>
      <p className="wr-meta">{t("rejectionBlocks")}</p>

      <h3 className="wr-section">{t("settingsRoles")}</h3>
      <p className="wr-meta">{t("rolesRulesHint")}</p>
      <label className="wr-label">{t("rolesDefaultOwner")}</label>
      <input value={defaultOwner} placeholder="name@example.com" onChange={e => setDefaultOwner(e.target.value)} />
      <label className="wr-label">{t("rolesRules")}</label>
      <textarea
        rows={4}
        value={rules}
        placeholder="/Privacy Data Book => owner=owner@example.com; reviewer=reviewer@example.com"
        onChange={e => setRules(e.target.value)}
      />

      <h3 className="wr-section">{t("settingsGenerated")}</h3>
      <label className="wr-label">{t("generatedPrefixes")}</label>
      <textarea rows={3} value={prefixes} placeholder="/Privacy Data Book" onChange={e => setPrefixes(e.target.value)} />
      <p className="wr-meta">{t("generatedHint")}</p>

      <h3 className="wr-section">{t("settingsBoard")}</h3>
      <label className="wr-check">
        <input type="checkbox" checked={w.enabled} onChange={e => setW({ enabled: e.target.checked })} />
        {t("wiEnabled")}
      </label>
      <p className="wr-meta">{t("wiPrivacy")}</p>
      {text(t("wiParentType"), "parentType", "Product Backlog Item / User Story / Issue")}
      {text(t("wiTaskType"), "taskType", "Task")}
      {text(t("wiTeam"), "team")}
      {text(t("wiAreaPath"), "areaPath")}
      {text(t("wiIterationPath"), "iterationPath")}
      {text(t("wiIterationFilter"), "iterationFilter", "Sprint")}
      <label className="wr-check">
        <input type="checkbox" checked={w.importComments} disabled={!w.enabled} onChange={e => setW({ importComments: e.target.checked })} />
        {t("wiImport")}
      </label>
    </Modal>
  );
}
