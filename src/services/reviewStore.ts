import * as SDK from "azure-devops-extension-sdk";
import { CommonServiceIds, IExtensionDataManager, IExtensionDataService } from "azure-devops-extension-api";
import { CommentThread, DEFAULT_SETTINGS, DEFAULT_WORK_ITEM_SETTINGS, PageDoc, PageKey, ReviewSettings, Revision, UserRef } from "./models";

let managerPromise: Promise<IExtensionDataManager> | undefined;

function manager(): Promise<IExtensionDataManager> {
  if (!managerPromise) {
    managerPromise = (async () => {
      const svc = await SDK.getService<IExtensionDataService>(CommonServiceIds.ExtensionDataService);
      const token = await SDK.getAccessToken();
      return svc.getExtensionDataManager(SDK.getExtensionContext().id, token);
    })();
  }
  return managerPromise;
}

/** Collection names allow letters, digits, '-' and '_' only. */
const commentsCollection = (projectId: string) => `comments-${projectId}`;
const revisionsCollection = (projectId: string) => `revisions-${projectId}`;
const pagesCollection = (projectId: string) => `pages-${projectId}`;
const settingsKey = (projectId: string) => `settings-${projectId}`;

/** Stable document id of a page: wiki id + FNV-1a hash of the lower-case path. */
export function pageDocId(wikiId: string, path: string): string {
  let h = 0x811c9dc5;
  const s = path.toLowerCase();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${wikiId}-${h.toString(16)}`;
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function currentUser(): UserRef {
  const u = SDK.getUser();
  return { id: u.id, name: u.displayName || u.name, imageUrl: u.imageUrl, login: u.name };
}

function samePage(a: PageKey, b: PageKey) {
  return a.wikiId === b.wikiId && a.path === b.path;
}

async function getAll<T>(collection: string): Promise<T[]> {
  try {
    return (await (await manager()).getDocuments(collection)) as T[];
  } catch (e: any) {
    // Collection does not exist yet
    if (e && (e.status === 404 || /not.?found|does not exist/i.test(String(e.message)))) return [];
    throw e;
  }
}

export async function getComments(page: PageKey): Promise<CommentThread[]> {
  const all = await getAll<CommentThread>(commentsCollection(page.projectId));
  return all.filter(c => samePage(c, page)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getRevisions(page: PageKey): Promise<Revision[]> {
  const all = await getAll<Revision>(revisionsCollection(page.projectId));
  return all.filter(r => samePage(r, page)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** All revisions of a project (used for the "pending reviews" counter per page). */
export async function getAllRevisions(projectId: string): Promise<Revision[]> {
  return getAll<Revision>(revisionsCollection(projectId));
}

export async function getAllComments(projectId: string): Promise<CommentThread[]> {
  return getAll<CommentThread>(commentsCollection(projectId));
}

export async function saveComment(c: CommentThread): Promise<CommentThread> {
  const m = await manager();
  return c.__etag === undefined
    ? m.createDocument(commentsCollection(c.projectId), c)
    : m.updateDocument(commentsCollection(c.projectId), c);
}

export async function deleteComment(c: CommentThread): Promise<void> {
  return (await manager()).deleteDocument(commentsCollection(c.projectId), c.id);
}

export async function saveRevision(r: Revision): Promise<Revision> {
  const m = await manager();
  return r.__etag === undefined
    ? m.createDocument(revisionsCollection(r.projectId), r)
    : m.updateDocument(revisionsCollection(r.projectId), r);
}

/** Thrown by a mutate callback to leave the document unchanged. */
export class SkipMutation extends Error {}

/**
 * Read-modify-write with optimistic concurrency (retries when someone else saved meanwhile).
 * The callback must spread the document it receives, so fields it does not know are preserved.
 */
async function mutate<T extends { id: string }>(collection: string, id: string, fn: (doc: T) => T): Promise<T> {
  const m = await manager();
  let lastError: any;
  for (let attempt = 0; attempt < 4; attempt++) {
    const doc = (await m.getDocument(collection, id)) as T;
    let next: T;
    try {
      next = fn(doc);
    } catch (e) {
      if (e instanceof SkipMutation) return doc;
      throw e;
    }
    try {
      const saved = await m.updateDocument(collection, next);
      // the host may return only part of the document: keep what was written, take the new etag
      return { ...next, ...(saved || {}) } as T;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

export function mutateComment(projectId: string, id: string, fn: (c: CommentThread) => CommentThread) {
  return mutate<CommentThread>(commentsCollection(projectId), id, fn);
}

export function mutateRevision(projectId: string, id: string, fn: (r: Revision) => Revision) {
  return mutate<Revision>(revisionsCollection(projectId), id, fn);
}

/** Page document, or undefined when the page has none yet (read-only: never creates it). */
export async function findPageDoc(key: PageKey): Promise<PageDoc | undefined> {
  try {
    return (await (await manager()).getDocument(pagesCollection(key.projectId), pageDocId(key.wikiId, key.path))) as PageDoc;
  } catch {
    return undefined;
  }
}

/** Page document; created on first use. */
export async function getPageDoc(key: PageKey): Promise<PageDoc> {
  const m = await manager();
  const id = pageDocId(key.wikiId, key.path);
  try {
    return (await m.getDocument(pagesCollection(key.projectId), id)) as PageDoc;
  } catch (e: any) {
    if (!(e && (e.status === 404 || /not.?found|does not exist/i.test(String(e.message))))) throw e;
  }
  try {
    return await m.createDocument(pagesCollection(key.projectId), { id, projectId: key.projectId, wikiId: key.wikiId, path: key.path, seq: 0 });
  } catch {
    // created by someone else meanwhile
    return (await m.getDocument(pagesCollection(key.projectId), id)) as PageDoc;
  }
}

/** All page documents of a project (roles shown in the page list). */
export async function getAllPageDocs(projectId: string): Promise<PageDoc[]> {
  return getAll<PageDoc>(pagesCollection(projectId));
}

export function mutatePageDoc(key: PageKey, fn: (p: PageDoc) => PageDoc) {
  return mutate<PageDoc>(pagesCollection(key.projectId), pageDocId(key.wikiId, key.path), fn);
}

export function normalizeSettings(v: Partial<ReviewSettings> | undefined): ReviewSettings {
  const s = { ...DEFAULT_SETTINGS, ...(v || {}) } as ReviewSettings;
  s.generatedPrefixes = Array.isArray(s.generatedPrefixes) ? s.generatedPrefixes : [];
  s.workItems = { ...DEFAULT_WORK_ITEM_SETTINGS, ...((v && v.workItems) || {}) };
  s.workItems.ownerRules = Array.isArray(s.workItems.ownerRules) ? s.workItems.ownerRules : [];
  if (v && v.roles) {
    s.roles = { defaultOwner: v.roles.defaultOwner || "", rules: Array.isArray(v.roles.rules) ? v.roles.rules : [] };
  } else {
    // 1.1.x kept the owner in the board settings
    s.roles = { defaultOwner: s.workItems.defaultOwner || "", rules: s.workItems.ownerRules.map(r => ({ prefix: r.prefix, owner: r.owner })) };
  }
  return s;
}

export async function getSettings(projectId: string): Promise<ReviewSettings> {
  try {
    return normalizeSettings(await (await manager()).getValue<ReviewSettings>(settingsKey(projectId)));
  } catch {
    return normalizeSettings(undefined);
  }
}

export async function saveSettings(projectId: string, s: ReviewSettings): Promise<ReviewSettings> {
  return normalizeSettings(await (await manager()).setValue(settingsKey(projectId), s));
}
