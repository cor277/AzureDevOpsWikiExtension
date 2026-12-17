import * as SDK from "azure-devops-extension-sdk";
import { CommonServiceIds, IExtensionDataManager, IExtensionDataService } from "azure-devops-extension-api";
import { CommentThread, DEFAULT_SETTINGS, PageKey, ReviewSettings, Revision, UserRef } from "./models";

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
const settingsKey = (projectId: string) => `settings-${projectId}`;

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function currentUser(): UserRef {
  const u = SDK.getUser();
  return { id: u.id, name: u.displayName || u.name, imageUrl: u.imageUrl };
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

/** Read-modify-write with optimistic concurrency (retries when someone else saved meanwhile). */
async function mutate<T extends { id: string }>(collection: string, id: string, fn: (doc: T) => T): Promise<T> {
  const m = await manager();
  let lastError: any;
  for (let attempt = 0; attempt < 4; attempt++) {
    const doc = (await m.getDocument(collection, id)) as T;
    try {
      return await m.updateDocument(collection, fn(doc));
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

export async function getSettings(projectId: string): Promise<ReviewSettings> {
  try {
    const v = await (await manager()).getValue<ReviewSettings>(settingsKey(projectId));
    return { ...DEFAULT_SETTINGS, ...(v || {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(projectId: string, s: ReviewSettings): Promise<ReviewSettings> {
  return (await manager()).setValue(settingsKey(projectId), s);
}
