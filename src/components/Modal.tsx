import * as React from "react";
import { t } from "../i18n";

export function Modal(props: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode; footer?: React.ReactNode }) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);
  return (
    <div className="wr-modal-backdrop" onMouseDown={e => e.target === e.currentTarget && props.onClose()}>
      <div className={"wr-modal" + (props.wide ? " wr-modal-wide" : "")} role="dialog" aria-label={props.title}>
        <div className="wr-modal-header">
          <h2>{props.title}</h2>
          <button className="wr-icon-btn" aria-label={t("close")} onClick={props.onClose}>
            ✕
          </button>
        </div>
        <div className="wr-modal-body">{props.children}</div>
        {props.footer && <div className="wr-modal-footer">{props.footer}</div>}
      </div>
    </div>
  );
}
