import { Revision, ReviewSettings, UserRef } from "./models";
import { WikiInfo, getPage, updatePage } from "./wikiService";
import { currentUser, mutateRevision } from "./reviewStore";
import { t } from "../i18n";
import { PageRoles, isApprover, voteCounts } from "./roles";

/**
 * Approval rules. With page roles, only approvers vote and `roles.requiredApprovals` are needed; the owner may
 * approve their own revision. Without approvers (no owner could be determined) anyone may vote, as in 1.0.
 */
const legacy = (roles?: PageRoles): roles is undefined => !roles || roles.approvers.length === 0;

export function approvalCount(r: Revision, settings: ReviewSettings, roles?: PageRoles): number {
  return r.votes.filter(
    v => v.vote === "approved" && (legacy(roles) ? settings.allowSelfApproval || v.user.id !== r.author.id : voteCounts(r, roles, v.user, settings.allowSelfApproval))
  ).length;
}

export function requiredApprovals(settings: ReviewSettings, roles?: PageRoles): number {
  return legacy(roles) ? Math.max(1, settings.requiredApprovals) : roles.requiredApprovals;
}

export function isApproved(r: Revision, settings: ReviewSettings, roles?: PageRoles): boolean {
  const blocked = r.votes.some(v => v.vote === "rejected" && (legacy(roles) || isApprover(roles, v.user)));
  return !blocked && approvalCount(r, settings, roles) >= requiredApprovals(settings, roles);
}

export function canVote(r: Revision, settings: ReviewSettings, user: UserRef, roles?: PageRoles): boolean {
  if (r.status !== "pending") return false;
  if (legacy(roles)) return settings.allowSelfApproval || r.author.id !== user.id;
  return voteCounts(r, roles, user, settings.allowSelfApproval);
}

/** Counts how many times `needle` occurs in `hay`. */
export function occurrences(hay: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    n++;
    i = hay.indexOf(needle, i + needle.length);
  }
  return n;
}

/** Start index of every occurrence of `needle` in `hay`. */
export function occurrenceIndexes(hay: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    out.push(i);
    i = hay.indexOf(needle, i + needle.length);
  }
  return out;
}

export const CONTEXT_CHARS = 40;

/** Context around the occurrence starting at `index`. */
export function contextAt(source: string, index: number, length: number) {
  return {
    contextBefore: source.slice(Math.max(0, index - CONTEXT_CHARS), index),
    contextAfter: source.slice(index + length, index + length + CONTEXT_CHARS)
  };
}

/**
 * Finds where a snippet revision applies in `source`.
 * Uses the stored context to pick the right occurrence when the text is not unique.
 */
export function locate(source: string, r: Pick<Revision, "originalText" | "contextBefore" | "contextAfter">): { index?: number; error?: string } {
  const original = r.originalText || "";
  const all = occurrenceIndexes(source, original);
  if (all.length === 0) return { error: t("errOriginalMissing") };
  if (all.length === 1) return { index: all[0] };
  const before = r.contextBefore || "";
  const after = r.contextAfter || "";
  if (before || after) {
    const exact = all.filter(i => source.slice(i - before.length, i) === before && source.slice(i + original.length, i + original.length + after.length) === after);
    if (exact.length === 1) return { index: exact[0] };
    // context partially changed: best score on the closest characters
    const score = (i: number) => {
      let s = 0;
      for (let k = 1; k <= before.length && source[i - k] === before[before.length - k]; k++) s++;
      for (let k = 0; k < after.length && source[i + original.length + k] === after[k]; k++) s++;
      return s;
    };
    const ranked = all.map(i => ({ i, s: score(i) })).sort((a, b) => b.s - a.s);
    if (ranked[0].s >= 8 && ranked[0].s > ranked[1].s) return { index: ranked[0].i };
  }
  return { error: t("errOriginalAmbiguous") };
}

/** Computes the new page content for a revision, given the current page content. */
export function computeNewContent(r: Revision, current: string, currentETag: string): { content?: string; error?: string } {
  if (r.type === "page") {
    if (r.baseETag && currentETag && r.baseETag !== currentETag && current !== r.baseContent) {
      return { error: t("errPageChanged") };
    }
    return { content: r.proposedContent || "" };
  }
  const found = locate(current, r);
  if (found.index === undefined) return { error: found.error };
  const i = found.index;
  return { content: current.slice(0, i) + (r.proposedText || "") + current.slice(i + (r.originalText || "").length) };
}

/** Applies the revision to the wiki page and stores the outcome. */
export async function applyRevision(r: Revision, wiki: WikiInfo): Promise<Revision> {
  const page = await getPage(r.projectId, wiki, r.path);
  const result = computeNewContent(r, page.content, page.eTag);
  const now = new Date().toISOString();
  if (result.error) {
    return mutateRevision(r.projectId, r.id, d => ({ ...d, status: "conflict", statusMessage: result.error, closedAt: now }));
  }
  try {
    await updatePage(r.projectId, wiki, r.path, result.content!, page.eTag, t("commitMessage", { title: r.title, author: r.author.name }));
  } catch (e: any) {
    if (e && e.status === 412) throw new Error(t("errPageChangedWhileApplying"));
    throw e;
  }
  return mutateRevision(r.projectId, r.id, d => ({ ...d, status: "applied", appliedBy: currentUser(), appliedAt: now, statusMessage: undefined }));
}
