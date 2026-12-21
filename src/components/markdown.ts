import { marked } from "marked";
import DOMPurify from "dompurify";
import { Revision } from "../services/models";
import { locate } from "../services/revisionLogic";

marked.setOptions({ gfm: true, breaks: false });

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Builds the "track changes" view: pending snippet revisions are rendered inline
 * as <del>original</del><ins>proposed</ins> (only when the snippet is unique and single-paragraph).
 */
export function applyTrackChanges(source: string, revisions: Revision[]): string {
  let out = source;
  for (const r of revisions) {
    if ((r.status !== "pending" && r.status !== "accepted") || r.type !== "replace" || !r.originalText) continue;
    if (/\n\s*\n/.test(r.originalText) || /\n\s*\n/.test(r.proposedText || "")) continue;
    const found = locate(out, r);
    if (found.index === undefined) continue;
    const del = `<del class="wr-del" data-rev="${r.id}">${escapeHtml(r.originalText)}</del>`;
    const ins = r.proposedText ? `<ins class="wr-ins" data-rev="${r.id}">${escapeHtml(r.proposedText)}</ins>` : "";
    out = out.slice(0, found.index) + del + ins + out.slice(found.index + r.originalText.length);
  }
  return out;
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Azure Wiki image size: ![alt](url =WxH), ![alt](url =Wx), ![alt](url =xH) -> <img width height>. */
export function azureImageSizes(source: string): string {
  return source.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?\s+=(\d*)x(\d*)\s*\)/g, (_m, alt: string, url: string, w: string, h: string) => {
    const size = (w ? ` width="${w}"` : "") + (h ? ` height="${h}"` : "");
    return `<img src="${escapeAttr(url)}" alt="${escapeAttr(alt)}"${size}>`;
  });
}

export function renderMarkdown(source: string): string {
  // Azure DevOps specific tokens that marked does not know
  const prepared = azureImageSizes(source.replace(/^\[\[_TOC_\]\]\s*$/gim, "").replace(/^\[\[_TOSP_\]\]\s*$/gim, ""));
  const html = marked.parse(prepared, { async: false }) as string;
  return DOMPurify.sanitize(html, { ADD_ATTR: ["data-rev", "target"] });
}

interface CharRef {
  node: Text;
  offset: number;
}

/**
 * Wraps the text matching `quote` (whitespace-insensitive, may span several elements)
 * in <mark> elements. Returns true when found.
 */
export function highlightQuote(root: HTMLElement, quote: string, className: string, dataId: string): boolean {
  const needle = quote.replace(/\s+/g, "");
  if (!needle) return false;
  const chars: CharRef[] = [];
  let hay = "";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const t = n as Text;
    const v = t.data;
    for (let i = 0; i < v.length; i++) {
      if (!/\s/.test(v[i])) {
        chars.push({ node: t, offset: i });
        hay += v[i];
      }
    }
  }
  const idx = hay.indexOf(needle);
  if (idx < 0) return false;
  const start = chars[idx];
  const end = chars[idx + needle.length - 1];

  // collect text nodes between start and end
  const nodes: Text[] = [];
  let collecting = false;
  const w2 = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while ((n = w2.nextNode())) {
    if (n === start.node) collecting = true;
    if (collecting) nodes.push(n as Text);
    if (n === end.node) break;
  }
  nodes.forEach(t => {
    const s = t === start.node ? start.offset : 0;
    const e = t === end.node ? end.offset + 1 : t.data.length;
    if (e <= s || !t.data.slice(s, e).trim()) return;
    const range = document.createRange();
    range.setStart(t, s);
    range.setEnd(t, e);
    const mark = document.createElement("mark");
    mark.className = className;
    mark.dataset.comment = dataId;
    try {
      range.surroundContents(mark);
    } catch {
      /* ignore partial overlaps */
    }
  });
  return true;
}
