import * as React from "react";
import { Button } from "azure-devops-ui/Button";
import { CommentReply } from "../services/models";
import { Avatar } from "./Avatar";
import { timeAgo } from "./util";
import { t } from "../i18n";

export function ReplyThread(props: { replies: CommentReply[]; onReply?: (text: string) => Promise<void>; placeholder?: string }) {
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const send = async () => {
    if (!text.trim() || !props.onReply) return;
    setBusy(true);
    try {
      await props.onReply(text.trim());
      setText("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wr-replies">
      {props.replies.map(r => (
        <div key={r.id} className="wr-reply">
          <Avatar user={r.author} />
          <div className="wr-reply-body">
            <div className="wr-meta">
              <strong>{r.author.name}</strong> · {timeAgo(r.createdAt)}
            </div>
            <div className="wr-text">{r.text}</div>
          </div>
        </div>
      ))}
      {props.onReply && (
        <div className="wr-reply-box">
          <textarea
            value={text}
            placeholder={props.placeholder || t("replyPlaceholder")}
            rows={text ? 3 : 1}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
            }}
          />
          {text.trim() && <Button text={t("reply")} primary disabled={busy} onClick={send} />}
        </div>
      )}
    </div>
  );
}
