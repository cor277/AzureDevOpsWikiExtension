import { PageDoc, PageRule, ReviewSettings, Revision, UserRef, sameLogin, underPrefix } from "./models";

/**
 * Roles of a page:
 *  - owner: approves revisions (by default the only approver) and gets the tasks of the reviewer's comments;
 *  - reviewer (optional, assigned by administrators): gets the page's parent work item and the tasks of
 *    everybody else's comments;
 *  - approvers: who can approve / reject revisions (default: the owner), and how many approvals are needed.
 * Each field comes from the page override, else the most specific path rule that sets it, else the default.
 */
export interface PageRoles {
  owner: string;
  ownerSource: "page" | "rule" | "default" | "lastAuthor" | "none";
  reviewer: string;
  reviewDue?: string;
  reviewDone?: PageDoc["reviewDone"];
  approvers: string[];
  requiredApprovals: number;
}

const clean = (s?: string) => (s || "").trim();

function fromRules<K extends keyof PageRule>(rules: PageRule[], path: string, key: K, has: (v: PageRule[K]) => boolean): PageRule[K] | undefined {
  const r = rules
    .filter(x => underPrefix(path, x.prefix) && has(x[key]))
    .sort((a, b) => b.prefix.trim().length - a.prefix.trim().length)[0];
  return r ? r[key] : undefined;
}

export async function resolveRoles(
  settings: ReviewSettings,
  path: string,
  page: PageDoc | undefined,
  lastAuthor: () => Promise<string | undefined>
): Promise<PageRoles> {
  const rules = settings.roles.rules || [];
  const nonEmpty = (v: unknown) => (Array.isArray(v) ? v.length > 0 : typeof v === "number" ? v > 0 : !!clean(v as string));

  let owner = clean(page?.owner);
  let ownerSource: PageRoles["ownerSource"] = "page";
  if (!owner) {
    owner = clean(fromRules(rules, path, "owner", nonEmpty));
    ownerSource = "rule";
  }
  if (!owner) {
    owner = clean(settings.roles.defaultOwner);
    ownerSource = "default";
  }
  if (!owner) {
    owner = clean(await lastAuthor().catch(() => undefined));
    ownerSource = owner ? "lastAuthor" : "none";
  }

  const reviewer = clean(page?.reviewer) || clean(fromRules(rules, path, "reviewer", nonEmpty));
  const approversRaw = (page?.approvers && page.approvers.length ? page.approvers : fromRules(rules, path, "approvers", nonEmpty)) || (owner ? [owner] : []);
  const approvers = approversRaw.map(clean).filter(Boolean);
  const required = page?.requiredApprovals || fromRules(rules, path, "requiredApprovals", nonEmpty) || settings.requiredApprovals || 1;
  return {
    owner,
    ownerSource,
    reviewer,
    reviewDue: page?.reviewDue,
    reviewDone: page?.reviewDone,
    approvers,
    requiredApprovals: approvers.length ? Math.min(Math.max(1, required), approvers.length) : Math.max(1, required)
  };
}

export const isApprover = (roles: PageRoles, user: Pick<UserRef, "login">) => roles.approvers.some(a => sameLogin(a, user.login));
export const isOwner = (roles: PageRoles, user: Pick<UserRef, "login">) => sameLogin(roles.owner, user.login);
export const isReviewer = (roles: PageRoles, user: Pick<UserRef, "login">) => sameLogin(roles.reviewer, user.login);

/** Whose task a comment / revision is: the reviewer's comments go to the owner, everybody else's to the reviewer. */
export function taskAssignee(roles: PageRoles, author: UserRef): string {
  if (roles.reviewer && !sameLogin(roles.reviewer, roles.owner)) {
    return sameLogin(author.login, roles.reviewer) ? roles.owner : roles.reviewer;
  }
  return roles.owner;
}

/** The page's parent work item belongs to the reviewer, or to the owner when there is none. */
export const parentAssignee = (roles: PageRoles) => roles.reviewer || roles.owner;

/** A vote counts when it comes from an approver; one's own revision only for the owner (or with self-approval). */
export function voteCounts(r: Revision, roles: PageRoles, user: UserRef, allowSelfApproval: boolean): boolean {
  if (!isApprover(roles, user)) return false;
  return user.id !== r.author.id || isOwner(roles, user) || allowSelfApproval;
}

/** Reviewer of a page without network calls (page list badges). */
export function resolveReviewer(settings: ReviewSettings, path: string, page: PageDoc | undefined): string {
  return clean(page?.reviewer) || clean(fromRules(settings.roles.rules || [], path, "reviewer", v => !!clean(v as string)));
}
