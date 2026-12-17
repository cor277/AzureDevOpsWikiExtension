import * as React from "react";
import { Button } from "azure-devops-ui/Button";
import { ReviewSettings } from "../services/models";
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

export function SettingsDialog(props: { settings: ReviewSettings; onSave: (s: ReviewSettings) => Promise<void>; onClose: () => void }) {
  const [s, setS] = React.useState(props.settings);
  const [busy, setBusy] = React.useState(false);
  return (
    <Modal
      title={t("settingsTitle")}
      onClose={props.onClose}
      footer={
        <>
          <Button
            text={t("save")}
            primary
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await props.onSave(s);
              } finally {
                setBusy(false);
              }
            }}
          />
          <Button text={t("cancel")} onClick={props.onClose} />
        </>
      }
    >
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
    </Modal>
  );
}
