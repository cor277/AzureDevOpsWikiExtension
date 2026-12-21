export interface UserRef {
  id: string;
  name: string;
  imageUrl?: string;
  /** Account name (usually the e-mail): matched against owner / reviewer / approvers. */
  login?: string;
}

/** Identifies a wiki page inside a project. */
export interface PageKey {
  projectId: string;
  wikiId: string;
  path: string;
}

export interface CommentReply {
  id: string;
  author: UserRef;
  text: string;
  createdAt: string;
  /** Id of the matching comment on the linked work item (posted by the extension or imported from it). */
  wiCommentId?: number;
}

/**
 * Fields shared by comments and revisions for the board integration.
 * All optional: documents written by older versions (or by external scripts) stay valid.
 */
export interface WorkItemLink {
  /** Task linked to this comment / revision. */
  workItemId?: number;
  /** Parent work item of the page (same value as the page document). */
  pbiId?: number;
  /** Sequential number of the item in its page ("Comment #3"). */
  number?: number;
  /** Work item comment id of the thread's first message. */
  wiCommentId?: number;
  /** Item status last mirrored to the work item (used to post closing / reopening comments once). */
  wiSyncedStatus?: string;
  /** Short-lived lock taken while the work item is being created. */
  wiClaim?: { by: string; at: string };
  /** Account the work item was last assigned to by the extension. */
  wiAssignee?: string;
}

/** A comment thread anchored to a piece of text of a wiki page (like a Word comment). */
export interface CommentThread extends PageKey, WorkItemLink {
  id: string;
  __etag?: number;
  kind: "comment";
  /** Text selected by the user when the comment was created ("" = whole-page comment). */
  quote: string;
  author: UserRef;
  text: string;
  createdAt: string;
  status: "active" | "resolved";
  resolvedBy?: UserRef;
  resolvedAt?: string;
  replies: CommentReply[];
}

export type Vote = "approved" | "rejected";

export interface ReviewVote {
  user: UserRef;
  vote: Vote;
  comment?: string;
  at: string;
}

/**
 * "accepted": approved on a generated page; the page is not written, the change waits to be
 * carried into the source model ("applied" + recepita once done).
 */
export type RevisionStatus = "pending" | "accepted" | "applied" | "rejected" | "withdrawn" | "conflict";

/**
 * A proposed change to a wiki page (like a Word tracked change).
 *  - "replace": replace one snippet (originalText -> proposedText) of the markdown source
 *  - "page": replace the whole page content (baseContent -> proposedContent)
 */
export interface Revision extends PageKey, WorkItemLink {
  id: string;
  __etag?: number;
  kind: "revision";
  type: "replace" | "page";
  title: string;
  description?: string;
  author: UserRef;
  createdAt: string;
  originalText?: string;
  proposedText?: string;
  /** Source text right before/after originalText: identifies the occurrence when the text is not unique. */
  contextBefore?: string;
  contextAfter?: string;
  baseContent?: string;
  proposedContent?: string;
  /** ETag of the page when the revision was created. */
  baseETag?: string;
  status: RevisionStatus;
  votes: ReviewVote[];
  replies: CommentReply[];
  appliedBy?: UserRef;
  appliedAt?: string;
  closedBy?: UserRef;
  closedAt?: string;
  acceptedBy?: UserRef;
  acceptedAt?: string;
  /** Set by external tooling when the change was carried into the source model (ISO date). */
  recepita?: string;
  statusMessage?: string;
}

/** Per-page document (collection pages-{projectId}). */
export interface PageDoc extends PageKey {
  id: string;
  __etag?: number;
  /** Parent work item ("Work on wiki page: ...") of the page. */
  pbiId?: number;
  /** Last number given to a comment / revision of the page. */
  seq?: number;
  wiClaim?: { by: string; at: string };
  /** Account the parent work item was last assigned to by the extension. */
  wiAssignee?: string;
  /** Account notified as reviewer on the parent work item. */
  wiReviewerNotified?: string;
  /** Review due date last written to the parent work item. */
  wiDueSynced?: string;

  // Page-level role overrides (set by project administrators; empty = inherited from the rules)
  owner?: string;
  reviewer?: string;
  /** Review due date (YYYY-MM-DD). */
  reviewDue?: string;
  approvers?: string[];
  requiredApprovals?: number;
  reviewAssignedBy?: UserRef;
  reviewAssignedAt?: string;
  /** Set by the reviewer when the review is finished. */
  reviewDone?: { by: UserRef; at: string };
}

/** Roles of a page, by path prefix (the most specific prefix wins, field by field). */
export interface PageRule {
  prefix: string;
  owner?: string;
  reviewer?: string;
  approvers?: string[];
  requiredApprovals?: number;
}

export interface RolesSettings {
  /** Owner of pages without a rule; "" = author of the page's last commit. */
  defaultOwner: string;
  rules: PageRule[];
}

export interface OwnerRule {
  /** Page path prefix, e.g. "/Privacy Data Book". */
  prefix: string;
  /** User (e-mail / account name) that owns the pages. */
  owner: string;
}

export interface WorkItemSettings {
  enabled: boolean;
  /** Parent work item type; "" = first available of Product Backlog Item, User Story, Requirement, Issue. */
  parentType: string;
  /** Child work item type. */
  taskType: string;
  /** Team used for default area / current iteration; "" = project default team. */
  team: string;
  /** "" = team default area. */
  areaPath: string;
  /** "" = team's current iteration. */
  iterationPath: string;
  /** Only team iterations whose path contains this text (e.g. "Sprint"); "" = all team iterations. */
  iterationFilter: string;
  /** @deprecated moved to ReviewSettings.roles (read once for migration). */
  defaultOwner: string;
  /** @deprecated moved to ReviewSettings.roles (read once for migration). */
  ownerRules: OwnerRule[];
  /** Import comments written directly on the work item into the hub thread. */
  importComments: boolean;
}

export interface ReviewSettings {
  /** Approvals required before a revision can be applied. */
  requiredApprovals: number;
  /** Whether the author's own approval counts. */
  allowSelfApproval: boolean;
  /** Apply automatically as soon as the required approvals are reached. */
  autoApply: boolean;
  /** Path prefixes of generated pages: approved revisions are never written, they become "accepted". */
  generatedPrefixes: string[];
  workItems: WorkItemSettings;
  roles: RolesSettings;
}

export const DEFAULT_WORK_ITEM_SETTINGS: WorkItemSettings = {
  enabled: false,
  parentType: "",
  taskType: "Task",
  team: "",
  areaPath: "",
  iterationPath: "",
  iterationFilter: "",
  defaultOwner: "",
  ownerRules: [],
  importComments: true
};

export const DEFAULT_SETTINGS: ReviewSettings = {
  requiredApprovals: 1,
  allowSelfApproval: false,
  autoApply: true,
  generatedPrefixes: [],
  workItems: DEFAULT_WORK_ITEM_SETTINGS,
  roles: { defaultOwner: "", rules: [] }
};

/** Case-insensitive comparison of account names / e-mails. */
export function sameLogin(a?: string, b?: string): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** True when `path` is `prefix` or below it (case-insensitive). */
export function underPrefix(path: string, prefix: string): boolean {
  const p = prefix.trim().replace(/\/+$/, "").toLowerCase();
  if (!p) return false;
  const x = path.toLowerCase();
  return x === p || x.startsWith(p + "/");
}

export function isGeneratedPage(settings: ReviewSettings, path: string): boolean {
  return (settings.generatedPrefixes || []).some(p => underPrefix(path, p));
}
