import * as React from "react";
import { Button } from "azure-devops-ui/Button";
import { CommentThread, UserRef } from "../services/models";
import { Avatar } from "./Avatar";
import { ReplyThread } from "./ReplyThread";
import { timeAgo } from "./util";
import { t } from "../i18n";
import { WorkItemLinks } from "./WorkItemBadge";

export interface CommentsPanelProps {
  comments: CommentThread[];
  me: UserRef;
  selectedId?: string;
  draftQuote?: string;
  onSelect: (id: string | undefined) => void;
  onCreate: (quote: string, text: string) => Promise<void>;
  onCancelDraft: () => void;
  onReply: (c: CommentThread, text: string) => Promise<void>;
  onToggleResolve: (c: CommentThread) => Promise<void>;
  onDelete: (c: CommentThread) => Promise<void>;
  /** Comments whose quoted text is no longer in the page. */
  orphanIds: string[];
  syncErrors: Record<string, string>;
  boardEnabled: boolean;
  workItemHref: (id: number) => string;
}

export function CommentsPanel(props: CommentsPanelProps) {
  const [filter, setFilter] = React.useState<"active" | "resolved" | "all">("active");
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const composing = props.draftQuote !== undefined;

  const list = props.comments.filter(c => filter === "all" || c.status === filter);

  // a deep link / click may select a comment hidden by the filter
  React.useEffect(() => {
    if (props.selectedId && props.comments.some(c => c.id === props.selectedId) && !list.some(c => c.id === props.selectedId)) setFilter("all");
  }, [props.selectedId, props.comments]);

  const create = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await props.onCreate(props.draftQuote || "", text.trim());
      setText("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wr-panel-content">
      <div className="wr-panel-toolbar">
        <select value={filter} onChange={e => setFilter(e.target.value as any)} aria-label={t("commentsFilter")}>
          <option value="active">{t("filterActive")}</option>
          <option value="resolved">{t("filterResolved")}</option>
          <option value="all">{t("filterAll")}</option>
        </select>
      </div>

      {composing && (
        <div className="wr-card wr-card-draft">
          {props.draftQuote && <blockquote className="wr-quote">{props.draftQuote}</blockquote>}
          <textarea
            autoFocus
            rows={4}
            value={text}
            placeholder={t("commentPlaceholder")}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => e.key === "Enter" && (e.ctrlKey || e.metaKey) && create()}
          />
          <div className="wr-actions">
            <Button text={t("comment")} primary disabled={busy || !text.trim()} onClick={create} />
            <Button text={t("cancel")} onClick={() => { setText(""); props.onCancelDraft(); }} />
          </div>
        </div>
      )}

      {list.length === 0 && !composing && (
        <div className="wr-empty">
          {t(filter === "active" ? "noCommentsActive" : filter === "resolved" ? "noCommentsResolved" : "noComments")}
          <br />
          {t("selectTextToComment")}
        </div>
      )}

      {list.map(c => (
        <div
          key={c.id}
          className={"wr-card" + (c.id === props.selectedId ? " wr-card-selected" : "") + (c.status === "resolved" ? " wr-card-resolved" : "")}
          data-card={c.id}
          onClick={() => props.onSelect(c.id)}
        >
          {c.quote && c.status === "active" && props.orphanIds.includes(c.id) && (
            <div className="wr-orphan" title={t("quoteMissingHint")}>
              {t("quoteMissing")}
            </div>
          )}
          {c.quote ? (
            <blockquote className={"wr-quote" + (props.orphanIds.includes(c.id) ? " wr-quote-orphan" : "")}>{c.quote}</blockquote>
          ) : (
            <div className="wr-quote-page">{t("wholePageComment")}</div>
          )}
          <div className="wr-reply">
            <Avatar user={c.author} />
            <div className="wr-reply-body">
              <div className="wr-meta">
                <strong>{c.author.name}</strong> · {timeAgo(c.createdAt)}
                {c.status === "resolved" && <span className="wr-pill wr-pill-ok">{t("resolved")}</span>}
              </div>
              <div className="wr-text">{c.text}</div>
            </div>
          </div>
          <WorkItemLinks
            enabled={props.boardEnabled}
            open={c.status === "active"}
            workItemId={c.workItemId}
            pbiId={c.pbiId}
            error={props.syncErrors[c.id]}
            href={props.workItemHref}
          />
          <ReplyThread replies={c.replies} onReply={c.status === "active" ? t => props.onReply(c, t) : undefined} />
          <div className="wr-actions" onClick={e => e.stopPropagation()}>
            <Button
              text={c.status === "active" ? t("resolve") : t("reopen")}
              iconProps={{ iconName: c.status === "active" ? "CheckMark" : "Undo" }}
              subtle
              onClick={() => props.onToggleResolve(c)}
            />
            {c.author.id === props.me.id && <Button text={t("delete")} iconProps={{ iconName: "Delete" }} subtle onClick={() => props.onDelete(c)} />}
          </div>
          {c.status === "resolved" && c.resolvedBy && (
            <div className="wr-meta">{t("resolvedBy", { name: c.resolvedBy.name, when: timeAgo(c.resolvedAt!) })}</div>
          )}
        </div>
      ))}
    </div>
  );

}
