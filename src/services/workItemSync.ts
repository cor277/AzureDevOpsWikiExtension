import { CommentReply, CommentThread, PageDoc, PageKey, ReviewSettings, Revision, UserRef, sameLogin } from "./models";
import { PageRoles, parentAssignee, resolveRoles, taskAssignee } from "./roles";
import * as store from "./reviewStore";
import { SkipMutation } from "./reviewStore";
import { WikiInfo, getPage, lastPageAuthor } from "./wikiService";
import * as wit from "./workItemService";
import { isAssignmentError, isMissing } from "./workItemService";
import { t } from "../i18n";

/**
 * Mirrors comments and revisions to the board:
 *  - one parent work item per page ("Work on wiki page: ..."), stored in the page document (pbiId);
 *  - one Task per comment / revision (workItemId on the document): the reviewer's comments go to the page
 *    owner, everybody else's to the reviewer (to the owner when the page has no reviewer);
 *  - the parent belongs to the reviewer (or the owner); it closes when all tasks are closed and, with a
 *    reviewer, the review is marked done;
 *  - every message is copied as a work item comment with @mentions (Azure DevOps sends the e-mails);
 *  - status changes close / reopen the Task, the parent closes when all its children are closed.
 * The hub thread is the source of truth. Failures never block the review: they are reported and
 * retried the next time the page is opened.
 */

export interface SyncContext {
  project: { id: string; name: string };
  wiki: WikiInfo;
  settings: ReviewSettings;
  me: UserRef;
  /** Deep link to the hub, opening the page and (optionally) a thread. */
  link: (path: string, itemId?: string) => Promise<string>;
}

export interface SyncResult {
  changed: boolean;
  /** Error per item id ("page" for the parent work item). */
  errors: Record<string, string>;
}

/** Marker in every comment posted by the extension: such comments are never imported back. */
export const MARKER = "[Wiki Review]";
const CLAIM_MS = 2 * 60 * 1000;

type Item = CommentThread | Revision;

const isComment = (i: Item): i is CommentThread => i.kind === "comment";

export function desiredOpen(i: Item): boolean {
  return isComment(i) ? i.status === "active" : i.status === "pending" || i.status === "accepted";
}

/** Task assignee changed since the extension last assigned it (roles edited, reviewer assigned...). */
function assigneeChanged(i: Item, desired: string): boolean {
  return !!i.workItemId && desiredOpen(i) && !!desired && !sameLogin(desired, i.wiAssignee);
}

function needsWork(i: Item, desired = ""): boolean {
  if (!i.workItemId) return desiredOpen(i);
  return !i.wiCommentId || i.replies.some(r => !r.wiCommentId) || i.wiSyncedStatus !== i.status || assigneeChanged(i, desired);
}

const pageTitle = (path: string) => path.split("/").pop() || path;
const truncate = (s: string, n = 80) => {
  const x = s.replace(/\s+/g, " ").trim();
  return x.length > n ? x.slice(0, n) + "…" : x;
};

// per-client serialization, so the same item is never synchronized twice at once
const queues: Record<string, Promise<unknown>> = {};
function serialized<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues[id] || Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  queues[id] = next.catch(() => undefined);
  return next;
}

function claimFresh(c: { by: string; at: string } | undefined, me: UserRef): boolean {
  return !!c && c.by !== me.id && Date.now() - new Date(c.at).getTime() < CLAIM_MS;
}

function mutateItem(i: Item, fn: (d: Item) => Item): Promise<Item> {
  return isComment(i)
    ? store.mutateComment(i.projectId, i.id, d => fn(d) as CommentThread)
    : store.mutateRevision(i.projectId, i.id, d => fn(d) as Revision);
}

// ---- per-context caches -------------------------------------------------------------------

interface CtxCache {
  area?: Promise<string>;
  iteration?: Promise<string>;
  lastAuthors: Record<string, Promise<string | undefined>>;
  roles: Record<string, PageRoles>;
}
const ctxCache = new WeakMap<SyncContext, CtxCache>();
function cache(ctx: SyncContext): CtxCache {
  let c = ctxCache.get(ctx);
  if (!c) ctxCache.set(ctx, (c = { lastAuthors: {}, roles: {} }));
  return c;
}

function areaPath(ctx: SyncContext): Promise<string> {
  const c = cache(ctx);
  const s = ctx.settings.workItems;
  if (!c.area) c.area = s.areaPath ? Promise.resolve(s.areaPath) : wit.teamDefaultArea(ctx.project.id, s.team).catch(() => "");
  return c.area;
}

function iterationPath(ctx: SyncContext): Promise<string> {
  const c = cache(ctx);
  const s = ctx.settings.workItems;
  if (!c.iteration) c.iteration = s.iterationPath ? Promise.resolve(s.iterationPath) : wit.teamCurrentIteration(ctx.project.id, s.team, s.iterationFilter).catch(() => "");
  return c.iteration;
}

function lastAuthor(ctx: SyncContext, path: string): Promise<string | undefined> {
  const c = cache(ctx);
  if (!c.lastAuthors[path]) {
    c.lastAuthors[path] = getPage(ctx.project.id, ctx.wiki, path)
      .then(p => lastPageAuthor(ctx.project.id, ctx.wiki, p.gitItemPath || ""))
      .catch(() => undefined);
  }
  return c.lastAuthors[path];
}

/** Roles of the page, read again at every synchronization (they may change at any time). */
async function refreshRoles(ctx: SyncContext, key: PageKey): Promise<PageRoles> {
  const page = await store.getPageDoc(key);
  const roles = await resolveRoles(ctx.settings, key.path, page, () => lastAuthor(ctx, key.path));
  cache(ctx).roles[key.path] = roles;
  return roles;
}

async function rolesOf(ctx: SyncContext, key: PageKey): Promise<PageRoles> {
  return cache(ctx).roles[key.path] || refreshRoles(ctx, key);
}

/**
 * Creates the work item, assigned to `owner`. If the assignment is refused (e.g. a user just added to the
 * organization is not resolvable yet), creates it unassigned: `assigned` is then false and the assignment
 * is retried at the next synchronization.
 */
async function createAssigned(
  ctx: SyncContext,
  type: string,
  fields: Record<string, unknown>,
  owner: string,
  parentId: number | undefined,
  warnings: string[]
): Promise<{ wi: wit.WorkItemLite; assigned: boolean }> {
  if (owner) {
    try {
      return { wi: await wit.createWorkItem(ctx.project.id, type, { ...fields, "System.AssignedTo": owner }, parentId), assigned: true };
    } catch (e: any) {
      if (!isAssignmentError(e)) throw e;
      warnings.push(t("wiOwnerRefused", { owner, error: message(e) }));
    }
  }
  return { wi: await wit.createWorkItem(ctx.project.id, type, fields, parentId), assigned: false };
}

/** Assigns an existing work item; false (with a warning) when the identity is refused. */
async function assign(ctx: SyncContext, id: number, who: string, warnings: string[]): Promise<wit.WorkItemLite | undefined> {
  try {
    return await wit.updateWorkItem(ctx.project.id, id, { "System.AssignedTo": who });
  } catch (e: any) {
    if (!isAssignmentError(e)) throw e;
    warnings.push(t("wiOwnerRefused", { owner: who, error: message(e) }));
    return undefined;
  }
}

// ---- parent work item -------------------------------------------------------------------

async function ensureParent(ctx: SyncContext, key: PageKey, warnings: string[]): Promise<PageDoc> {
  let p = await store.getPageDoc(key);
  if (p.pbiId) {
    try {
      await wit.addTag(ctx.project.id, await wit.getWorkItem(ctx.project.id, p.pbiId));
      return p;
    } catch (e) {
      if (!isMissing(e)) throw e;
      // deleted on the board: forget it and create a new one
      log("parent work item deleted, recreating", p.pbiId);
      const gone = p.pbiId;
      p = await store.mutatePageDoc(key, d => (d.pbiId === gone ? { ...d, pbiId: undefined } : d));
      if (p.pbiId) return p;
    }
  }
  const at = new Date().toISOString();
  let mine = false;
  p = await store.mutatePageDoc(key, d => {
    mine = false;
    if (d.pbiId || claimFresh(d.wiClaim, ctx.me)) throw new SkipMutation();
    mine = true;
    return { ...d, wiClaim: { by: ctx.me.id, at } };
  });
  if (p.pbiId) return p;
  if (!mine) throw new Error(t("wiBusy"));
  log("creating parent work item", key.path);
  try {
    const type = await wit.resolveParentType(ctx.project.id, ctx.settings.workItems.parentType);
    const link = await ctx.link(key.path);
    const created = await createAssigned(
      ctx,
      type,
      {
        "System.Title": t("wiParentTitle", { page: pageTitle(key.path) }),
        "System.Description": `<p>${wit.escapeHtml(t("wiParentDescription"))} <a href="${wit.escapeHtml(link)}">${wit.escapeHtml(key.path)}</a></p>`,
        "System.AreaPath": await areaPath(ctx),
        "System.IterationPath": await iterationPath(ctx)
      },
      parentAssignee(await rolesOf(ctx, key)),
      undefined,
      warnings
    );
    const assignee = created.assigned ? parentAssignee(await rolesOf(ctx, key)) : undefined;
    return await store.mutatePageDoc(key, d => ({ ...d, pbiId: created.wi.id, wiClaim: undefined, wiAssignee: assignee }));
  } catch (e) {
    await store.mutatePageDoc(key, d => ({ ...d, wiClaim: undefined })).catch(() => undefined);
    throw e;
  }
}

// ---- task ---------------------------------------------------------------------------------

async function createTask(ctx: SyncContext, item: Item, warnings: string[]): Promise<Item> {
  const key: PageKey = { projectId: item.projectId, wikiId: item.wikiId, path: item.path };
  const parent = await ensureParent(ctx, key, warnings);
  const numbered = item.number ? parent : await store.mutatePageDoc(key, d => ({ ...d, seq: (d.seq || 0) + 1 }));
  const number = item.number || numbered.seq || 1;
  const link = await ctx.link(item.path, item.id);
  const excerpt = isComment(item) ? item.quote : item.originalText || "";
  const label = isComment(item) ? t("wiTaskComment", { n: number }) : t("wiTaskRevision", { n: number });
  const created = await createAssigned(
    ctx,
    ctx.settings.workItems.taskType || "Task",
    {
      "System.Title": t("wiTaskTitle", { label, page: pageTitle(item.path) }),
      "System.Description":
        `<p>${wit.escapeHtml(label)} · <a href="${wit.escapeHtml(link)}">${wit.escapeHtml(t("wiOpenThread"))}</a> · ${wit.escapeHtml(item.path)}</p>` +
        (excerpt ? `<p><i>«${wit.escapeHtml(truncate(excerpt))}»</i></p>` : ""),
      "System.AreaPath": await areaPath(ctx),
      "System.IterationPath": await iterationPath(ctx)
    },
    taskAssignee(await rolesOf(ctx, key), item.author),
    parent.pbiId,
    warnings
  );
  const assignee = created.assigned ? taskAssignee(await rolesOf(ctx, key), item.author) : undefined;
  return mutateItem(item, d => ({ ...d, workItemId: created.wi.id, pbiId: parent.pbiId, number, wiSyncedStatus: d.status, wiAssignee: assignee }));
}

// ---- conversation -------------------------------------------------------------------------

async function post(ctx: SyncContext, item: Item, author: UserRef, owner: wit.IdentityRefLite | undefined, body: string): Promise<number> {
  const link = await ctx.link(item.path, item.id);
  const cc = owner && owner.id !== author.id ? ` · cc ${wit.mention(owner.id, owner.displayName)}` : "";
  const html =
    `<p>${MARKER} ${wit.mention(author.id, author.name)} · <a href="${wit.escapeHtml(link)}">${wit.escapeHtml(t("wiOpenThread"))}</a>${cc}</p>` +
    `<p>${wit.textToHtml(body)}</p>`;
  return (await wit.addComment(ctx.project.id, item.workItemId!, html)).id;
}

async function postNote(ctx: SyncContext, item: Item, text: string) {
  await wit.addComment(ctx.project.id, item.workItemId!, `<p>${MARKER} ${wit.textToHtml(text)}</p>`);
}

function statusNote(i: Item): string {
  const lastReply = i.replies.length ? i.replies[i.replies.length - 1].text : "";
  const withReason = (s: string, reason?: string) => (reason ? `${s}: ${reason}` : s);
  if (isComment(i)) return i.status === "resolved" ? withReason(t("wiNoteResolved"), lastReply) : t("wiNoteReopened");
  switch (i.status) {
    case "accepted":
      return t("wiNoteAccepted");
    case "applied":
      return withReason(i.recepita ? t("wiNoteRecepita") : t("wiNoteApplied"), i.statusMessage);
    case "rejected":
      return withReason(t("wiNoteRejected"), i.statusMessage || lastReply);
    case "withdrawn":
      return withReason(t("wiNoteWithdrawn"), i.statusMessage);
    case "conflict":
      return withReason(t("wiNoteConflict"), i.statusMessage);
    default:
      return t("wiNoteReopened");
  }
}

/** Forgets a deleted task (and the comment ids that pointed into it), so it is created again. */
function unlinkTask(item: Item): Promise<Item> {
  const gone = item.workItemId;
  return mutateItem(item, d =>
    d.workItemId !== gone
      ? d
      : ({
          ...d,
          workItemId: undefined,
          pbiId: undefined,
          wiCommentId: undefined,
          wiSyncedStatus: undefined,
          replies: d.replies.map(r => (r.id.startsWith("wi-") ? r : { ...r, wiCommentId: undefined }))
        } as Item)
  );
}

async function syncExisting(ctx: SyncContext, item: Item, warnings: string[]): Promise<Item> {
  let task: wit.WorkItemLite;
  try {
    task = await wit.getWorkItem(ctx.project.id, item.workItemId!);
  } catch (e) {
    if (!isMissing(e)) throw e;
    log("task deleted", item.workItemId, desiredOpen(item) ? "recreating" : "item closed, not recreated");
    item = await unlinkTask(item);
    if (!desiredOpen(item)) return item;
    item = await createTask(ctx, item, warnings);
    task = await wit.getWorkItem(ctx.project.id, item.workItemId!);
  }
  await wit.addTag(ctx.project.id, task);

  // 0. assignee (roles changed since the task was assigned)
  const desired = taskAssignee(await rolesOf(ctx, item), item.author);
  if (assigneeChanged(item, desired) || (desired && desiredOpen(item) && !task.assignedTo)) {
    const updated = await assign(ctx, task.id, desired, warnings);
    if (updated) {
      task = updated;
      item = await mutateItem(item, d => ({ ...d, wiAssignee: desired }));
    }
  }
  const owner = task.assignedTo;

  // 1. first message and replies not yet copied
  if (!item.wiCommentId) {
    const body = isComment(item) ? item.text : item.description || t("wiRevisionProposed");
    const id = await post(ctx, item, item.author, owner, body);
    item = await mutateItem(item, d => ({ ...d, wiCommentId: d.wiCommentId || id }));
  }
  for (const r of item.replies.filter(x => !x.wiCommentId)) {
    const id = await post(ctx, item, r.author, owner, r.text);
    item = await mutateItem(item, d => ({ ...d, replies: d.replies.map(x => (x.id === r.id && !x.wiCommentId ? { ...x, wiCommentId: id } : x)) }));
  }

  // 2. status
  if (item.wiSyncedStatus !== item.status) {
    const cat = await wit.stateCategory(ctx.project.id, task.type, task.state);
    const isClosed = cat === "Completed" || cat === "Removed";
    const wantOpen = desiredOpen(item);
    if (wantOpen && cat === "Completed") {
      await wit.updateWorkItem(ctx.project.id, task.id, { "System.State": await wit.targetState(ctx.project.id, task.type, false) });
      await postNote(ctx, item, statusNote(item));
    } else if (!wantOpen && !isClosed) {
      await postNote(ctx, item, statusNote(item));
      await wit.updateWorkItem(ctx.project.id, task.id, { "System.State": await wit.targetState(ctx.project.id, task.type, true) });
    } else if (wantOpen && item.status === "accepted") {
      await postNote(ctx, item, statusNote(item));
    }
    // already in the right state (e.g. closed by an external script): just record it
    const status = item.status;
    item = await mutateItem(item, d => ({ ...d, wiSyncedStatus: status }));
  }
  return item;
}

/** Imports comments written directly on the work item (not by the extension) as replies. */
async function importComments(ctx: SyncContext, item: Item): Promise<boolean> {
  const comments = await wit.listComments(ctx.project.id, item.workItemId!);
  const known = new Set<number>([item.wiCommentId || 0, ...item.replies.map(r => r.wiCommentId || 0)]);
  const fresh = comments.filter(c => !known.has(c.id) && !c.text.includes(MARKER));
  if (!fresh.length) return false;
  await mutateItem(item, d => {
    const have = new Set(d.replies.map(r => r.wiCommentId));
    const add: CommentReply[] = fresh
      .filter(c => !have.has(c.id))
      .map(c => ({
        id: `wi-${c.id}`,
        author: { id: c.createdBy.id, name: c.createdBy.displayName, imageUrl: c.createdBy.imageUrl },
        text: wit.htmlToText(c.text),
        createdAt: c.createdDate,
        wiCommentId: c.id
      }));
    if (!add.length) throw new SkipMutation();
    return { ...d, replies: [...d.replies, ...add].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) };
  });
  return true;
}

async function syncItem(ctx: SyncContext, item: Item, withImport: boolean, warnings: string[]): Promise<boolean> {
  let changed = false;
  const desired = taskAssignee(await rolesOf(ctx, item), item.author);
  // on page open: notice tasks deleted on the board (and tag old ones)
  if (withImport && item.workItemId && desiredOpen(item) && !needsWork(item, desired)) {
    try {
      const task = await wit.getWorkItem(ctx.project.id, item.workItemId);
      await wit.addTag(ctx.project.id, task);
      // created unassigned (identity not resolvable at the time): retry
      if (!task.assignedTo && desired && (await assign(ctx, task.id, desired, warnings))) {
        item = await mutateItem(item, d => ({ ...d, wiAssignee: desired }));
        changed = true;
      }
    } catch (e) {
      if (!isMissing(e)) throw e;
      log("task deleted, recreating", item.workItemId);
      item = await unlinkTask(item);
      changed = true;
    }
  }
  if (needsWork(item, desired)) {
    const at = new Date().toISOString();
    let mine = false;
    let reason = "";
    const claimed = await mutateItem(item, d => {
      mine = false;
      if (!needsWork(d, desired)) {
        reason = "already synchronized";
        throw new SkipMutation();
      }
      if (claimFresh(d.wiClaim, ctx.me)) {
        reason = "another user is synchronizing it";
        throw new SkipMutation();
      }
      mine = true;
      return { ...d, wiClaim: { by: ctx.me.id, at } };
    });
    if (!mine) log("skipped", item.id, reason);
    if (mine) {
      log("synchronizing", item.id, claimed.workItemId ? `task ${claimed.workItemId}` : "new task");
      try {
        let cur = claimed;
        if (!cur.workItemId) cur = await createTask(ctx, cur, warnings);
        cur = await syncExisting(ctx, cur, warnings);
        changed = true;
      } finally {
        await mutateItem(item, d => ({ ...d, wiClaim: undefined })).catch(() => undefined);
      }
    }
  }
  if (withImport && ctx.settings.workItems.importComments && item.workItemId && desiredOpen(item)) {
    changed = (await importComments(ctx, item)) || changed;
  }
  return changed;
}

/**
 * Parent work item of the page: created as soon as a reviewer is assigned, assigned to the reviewer (or
 * the owner), closed when all tasks are closed (and, with a reviewer, the review is done), reopened otherwise.
 */
async function syncParent(ctx: SyncContext, key: PageKey, items: Item[], warnings: string[]) {
  const roles = await rolesOf(ctx, key);
  const reviewOpen = !!roles.reviewer && !roles.reviewDone;
  let p = await store.getPageDoc(key);
  const linked = items.filter(i => i.workItemId);
  if (!p.pbiId && !reviewOpen) return;
  if (!p.pbiId) p = await ensureParent(ctx, key, warnings);
  if (!p.pbiId) return;

  let parent: wit.WorkItemLite;
  try {
    parent = await wit.getWorkItem(ctx.project.id, p.pbiId);
  } catch (e) {
    if (!isMissing(e)) throw e;
    const gone = p.pbiId;
    await store.mutatePageDoc(key, d => (d.pbiId === gone ? { ...d, pbiId: undefined, wiAssignee: undefined, wiReviewerNotified: undefined } : d));
    return;
  }
  await wit.addTag(ctx.project.id, parent);

  // owner of the parent: reviewer, else page owner
  const desired = parentAssignee(roles);
  if (desired && (!sameLogin(desired, p.wiAssignee) || !parent.assignedTo)) {
    const updated = await assign(ctx, parent.id, desired, warnings);
    if (updated) {
      parent = updated;
      p = await store.mutatePageDoc(key, d => ({ ...d, wiAssignee: desired }));
    }
  }

  // tell the reviewer (once per assignment), with the due date
  // (only once the parent is actually assigned to the reviewer, so the @mention reaches a real identity)
  if (roles.reviewer && !sameLogin(roles.reviewer, p.wiReviewerNotified) && sameLogin(p.wiAssignee, roles.reviewer) && parent.assignedTo) {
    const who = wit.mention(parent.assignedTo.id, parent.assignedTo.displayName);
    const link = await ctx.link(key.path);
    const due = roles.reviewDue ? ` · ${wit.escapeHtml(t("wiDue", { date: roles.reviewDue }))}` : "";
    await wit.addComment(
      ctx.project.id,
      parent.id,
      `<p>${MARKER} ${wit.escapeHtml(t("wiReviewAssigned"))} ${who}${due} · <a href="${wit.escapeHtml(link)}">${wit.escapeHtml(t("wiOpenThread"))}</a></p>`
    );
    const reviewer = roles.reviewer;
    p = await store.mutatePageDoc(key, d => ({ ...d, wiReviewerNotified: reviewer }));
  }

  // review due date -> Target Date of the parent (whenever it changes, whatever set it)
  const due = roles.reviewer ? roles.reviewDue || "" : "";
  if (due !== (p.wiDueSynced || "")) {
    try {
      await wit.updateWorkItem(ctx.project.id, parent.id, { "Microsoft.VSTS.Scheduling.TargetDate": due ? `${due}T00:00:00.000Z` : null });
      p = await store.mutatePageDoc(key, d => ({ ...d, wiDueSynced: due }));
    } catch (e) {
      warnings.push(t("wiDueRefused", { error: message(e) }));
    }
  }

  const anyOpen = linked.some(desiredOpen) || reviewOpen;
  const cat = await wit.stateCategory(ctx.project.id, parent.type, parent.state);
  if (!anyOpen && cat !== "Completed" && cat !== "Removed") {
    const note = roles.reviewer ? t("wiNoteReviewDone") : t("wiNoteParentClosed");
    await wit.addComment(ctx.project.id, parent.id, `<p>${MARKER} ${wit.escapeHtml(note)}</p>`);
    await wit.updateWorkItem(ctx.project.id, parent.id, { "System.State": await wit.targetState(ctx.project.id, parent.type, true) });
  } else if (anyOpen && cat === "Completed") {
    await wit.updateWorkItem(ctx.project.id, parent.id, { "System.State": await wit.targetState(ctx.project.id, parent.type, false) });
  }
}

const message = (e: any) => (e && e.message ? e.message : String(e));

function log(...args: unknown[]) {
  console.info("[WikiReview] board sync:", ...args);
}

/**
 * Synchronizes the items of a page (all of them, or only `onlyId`) and the page's parent work item.
 * `withImport`: also import comments written on the work items (done when the page is opened).
 */
export async function syncPage(ctx: SyncContext, key: PageKey, opts: { onlyId?: string; withImport?: boolean } = {}): Promise<SyncResult> {
  const result: SyncResult = { changed: false, errors: {} };
  if (!ctx.settings.workItems.enabled) return result;
  const [cs, rs] = await Promise.all([store.getComments(key), store.getRevisions(key)]);
  const items: Item[] = [...cs, ...rs];
  await refreshRoles(ctx, key);
  for (const item of items) {
    if (opts.onlyId && item.id !== opts.onlyId) continue;
    const warnings: string[] = [];
    try {
      if (await serialized(item.id, () => syncItem(ctx, item, !!opts.withImport, warnings))) result.changed = true;
    } catch (e) {
      warnings.push(message(e));
    }
    if (warnings.length) result.errors[item.id] = warnings.join(" · ");
  }
  try {
    const fresh = result.changed ? [...(await store.getComments(key)), ...(await store.getRevisions(key))] : items;
    const warnings: string[] = [];
    await serialized("page-" + key.path, () => syncParent(ctx, key, fresh, warnings));
    if (warnings.length) result.errors.page = warnings.join(" · ");
  } catch (e) {
    result.errors.page = message(e);
  }
  return result;
}

/** Before a comment is deleted: close its task with a note. */
export async function closeForDeletion(ctx: SyncContext, item: CommentThread) {
  if (!ctx.settings.workItems.enabled || !item.workItemId) return;
  const task = await wit.getWorkItem(ctx.project.id, item.workItemId);
  const cat = await wit.stateCategory(ctx.project.id, task.type, task.state);
  await postNote(ctx, item, t("wiNoteDeleted"));
  if (cat !== "Completed" && cat !== "Removed") {
    await wit.updateWorkItem(ctx.project.id, task.id, { "System.State": await wit.targetState(ctx.project.id, task.type, true) });
  }
}
