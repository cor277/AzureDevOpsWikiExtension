import * as React from "react";
import { diffLines, diffWordsWithSpace } from "diff";
import { t } from "../i18n";

export function DiffView(props: { before: string; after: string; mode: "words" | "lines" }) {
  const parts = props.mode === "words" ? diffWordsWithSpace(props.before, props.after) : diffLines(props.before, props.after);
  if (props.mode === "lines") {
    return (
      <div className="wr-diff wr-diff-lines">
        {parts.map((p, i) => {
          const cls = p.added ? "wr-line-add" : p.removed ? "wr-line-del" : "wr-line-ctx";
          const sign = p.added ? "+" : p.removed ? "-" : " ";
          let lines = p.value.replace(/\n$/, "").split("\n");
          if (!p.added && !p.removed && lines.length > 6) {
            lines = [...lines.slice(0, 2), t("unchangedLines", { n: lines.length - 4 }), ...lines.slice(-2)];
          }
          return lines.map((l, j) => (
            <div key={`${i}-${j}`} className={cls}>
              <span className="wr-sign">{sign}</span>
              {l || " "}
            </div>
          ));
        })}
      </div>
    );
  }
  return (
    <div className="wr-diff wr-diff-words">
      {parts.map((p, i) =>
        p.added ? (
          <ins key={i} className="wr-ins">{p.value}</ins>
        ) : p.removed ? (
          <del key={i} className="wr-del">{p.value}</del>
        ) : (
          <span key={i}>{p.value}</span>
        )
      )}
    </div>
  );
}
