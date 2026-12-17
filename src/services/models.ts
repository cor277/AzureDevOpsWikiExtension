export interface UserRef {
  id: string;
  name: string;
  imageUrl?: string;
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
}

/** A comment thread anchored to a piece of text of a wiki page (like a Word comment). */
export interface CommentThread extends PageKey {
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

export type RevisionStatus = "pending" | "applied" | "rejected" | "withdrawn" | "conflict";

/**
 * A proposed change to a wiki page (like a Word tracked change).
 *  - "replace": replace one snippet (originalText -> proposedText) of the markdown source
 *  - "page": replace the whole page content (baseContent -> proposedContent)
 */
export interface Revision extends PageKey {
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
  statusMessage?: string;
}

export interface ReviewSettings {
  /** Approvals required before a revision can be applied. */
  requiredApprovals: number;
  /** Whether the author's own approval counts. */
  allowSelfApproval: boolean;
  /** Apply automatically as soon as the required approvals are reached. */
  autoApply: boolean;
}

export const DEFAULT_SETTINGS: ReviewSettings = {
  requiredApprovals: 1,
  allowSelfApproval: false,
  autoApply: true
};
