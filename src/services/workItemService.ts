import { baseUrl, request } from "./wikiService";

/** Work item tracking REST calls (scope vso.work_write). */

const API = "api-version=7.1";
const COMMENTS_API = "api-version=7.1-preview.4";

export interface IdentityRefLite {
  id: string;
  displayName: string;
  uniqueName?: string;
  imageUrl?: string;
}

export interface WorkItemLite {
  id: number;
  type: string;
  state: string;
  assignedTo?: IdentityRefLite;
  tags: string[];
}

/** Tag put on every work item created by the extension. */
export const TAG = "wiki review";

/** True when the error says the work item does not exist (deleted) or cannot be read. */
export function isMissing(e: any): boolean {
  return !!e && (e.status === 404 || /TF401232/.test(String(e.message)));
}

/** True when the error is about the assigned identity (unknown user, not a project member...). */
export function isAssignmentError(e: any): boolean {
  return !!e && /Assigned ?To|identity|identit|TF401320/i.test(String(e.message));
}

export function hasTag(w: WorkItemLite): boolean {
  return w.tags.some(x => x.toLowerCase() === TAG);
}

/** Adds the extension tag to an existing work item. */
export async function addTag(projectId: string, w: WorkItemLite): Promise<void> {
  if (hasTag(w)) return;
  await updateWorkItem(projectId, w.id, { "System.Tags": [...w.tags, TAG].join("; ") });
}

export interface WorkItemComment {
  id: number;
  text: string;
  createdBy: IdentityRefLite;
  createdDate: string;
  isDeleted?: boolean;
}

export type StateCategory = "Proposed" | "InProgress" | "Resolved" | "Completed" | "Removed";

interface PatchOp {
  op: "add" | "replace" | "remove" | "test";
  path: string;
  value?: unknown;
}

const teamSegment = (team: string) => (team ? `${encodeURIComponent(team)}/` : "");

function toLite(json: any): WorkItemLite {
  const f = json.fields || {};
  const tags = String(f["System.Tags"] || "")
    .split(";")
    .map((x: string) => x.trim())
    .filter(Boolean);
  return { id: json.id, type: f["System.WorkItemType"], state: f["System.State"], assignedTo: f["System.AssignedTo"], tags };
}

export async function workItemUrl(projectName: string, id: number): Promise<string> {
  return `${await baseUrl()}${encodeURIComponent(projectName)}/_workitems/edit/${id}`;
}

const typeCache: Record<string, Promise<string[]>> = {};

export function listWorkItemTypes(projectId: string): Promise<string[]> {
  if (!typeCache[projectId]) {
    typeCache[projectId] = (async () => {
      const res = await request(`${await baseUrl()}${projectId}/_apis/wit/workitemtypes?${API}`);
      const json = await res.json();
      return (json.value || []).map((t: any) => t.name as string);
    })();
    typeCache[projectId].catch(() => delete typeCache[projectId]);
  }
  return typeCache[projectId];
}

const PARENT_CANDIDATES = ["Product Backlog Item", "User Story", "Requirement", "Issue"];

/** Configured parent type, or the backlog type of the project's process. */
export async function resolveParentType(projectId: string, configured: string): Promise<string> {
  if (configured) return configured;
  const types = await listWorkItemTypes(projectId);
  const found = PARENT_CANDIDATES.find(c => types.some(t => t.toLowerCase() === c.toLowerCase()));
  if (!found) throw new Error("No backlog work item type found (Product Backlog Item, User Story, Requirement, Issue)");
  return found;
}

const stateCache: Record<string, Promise<{ name: string; category: StateCategory }[]>> = {};

export function getStates(projectId: string, type: string) {
  const k = `${projectId}|${type}`;
  if (!stateCache[k]) {
    stateCache[k] = (async () => {
      const res = await request(`${await baseUrl()}${projectId}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/states?${API}`);
      const json = await res.json();
      return (json.value || []).map((s: any) => ({ name: s.name, category: s.category }));
    })();
    stateCache[k].catch(() => delete stateCache[k]);
  }
  return stateCache[k];
}

export async function stateCategory(projectId: string, type: string, state: string): Promise<StateCategory | undefined> {
  return (await getStates(projectId, type)).find(s => s.name === state)?.category;
}

/** First state of the type for "closed" (Completed) or "open again" (InProgress, else Proposed). */
export async function targetState(projectId: string, type: string, closed: boolean): Promise<string> {
  const states = await getStates(projectId, type);
  const pick = closed
    ? states.find(s => s.category === "Completed")
    : states.find(s => s.category === "InProgress") || states.find(s => s.category === "Proposed");
  if (!pick) throw new Error(`No ${closed ? "closed" : "open"} state for ${type}`);
  return pick.name;
}

/** Team default area path ("" when the team does not use area paths). */
export async function teamDefaultArea(projectId: string, team: string): Promise<string> {
  const res = await request(`${await baseUrl()}${projectId}/${teamSegment(team)}_apis/work/teamsettings/teamfieldvalues?${API}`);
  const json = await res.json();
  return json.field && json.field.referenceName === "System.AreaPath" ? json.defaultValue || "" : "";
}

export interface IterationLite {
  path: string;
  startDate?: string;
  finishDate?: string;
}

/**
 * Picks the sprint for new work: the one containing today; otherwise (holiday gap, or the
 * "current" sprint already finished) the next one to start; if there is none, the last one.
 * Dates are compared as calendar days (YYYY-MM-DD), the finish day included.
 */
export function pickIteration(iterations: IterationLite[], today: string): string {
  const day = (d?: string) => (d ? d.slice(0, 10) : "");
  const dated = iterations.filter(i => day(i.startDate) && day(i.finishDate));
  const current = dated.find(i => day(i.startDate) <= today && today <= day(i.finishDate));
  if (current) return current.path;
  const future = dated.filter(i => day(i.startDate) > today).sort((a, b) => day(a.startDate).localeCompare(day(b.startDate)));
  if (future.length) return future[0].path;
  const past = [...dated].sort((a, b) => day(b.finishDate).localeCompare(day(a.finishDate)));
  if (past.length) return past[0].path;
  return iterations.length ? iterations[iterations.length - 1].path : "";
}

function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Path of the team's sprint for new work ("" when the team has no sprints). */
export async function teamCurrentIteration(projectId: string, team: string, filter = ""): Promise<string> {
  const res = await request(`${await baseUrl()}${projectId}/${teamSegment(team)}_apis/work/teamsettings/iterations?${API}`);
  const json = await res.json();
  const list: IterationLite[] = (json.value || []).map((i: any) => ({
    path: i.path,
    startDate: i.attributes && i.attributes.startDate,
    finishDate: i.attributes && i.attributes.finishDate
  }));
  const f = filter.trim().toLowerCase();
  return pickIteration(f ? list.filter(i => i.path.toLowerCase().includes(f)) : list, localToday());
}

export async function getWorkItem(projectId: string, id: number): Promise<WorkItemLite> {
  const res = await request(`${await baseUrl()}${projectId}/_apis/wit/workitems/${id}?fields=System.WorkItemType,System.State,System.AssignedTo,System.Tags&${API}`);
  return toLite(await res.json());
}

export async function createWorkItem(projectId: string, type: string, fields: Record<string, unknown>, parentId?: number): Promise<WorkItemLite> {
  const ops: PatchOp[] = Object.keys(fields)
    .filter(k => fields[k] !== undefined && fields[k] !== "")
    .map(k => ({ op: "add", path: `/fields/${k}`, value: fields[k] }));
  ops.push({ op: "add", path: "/fields/System.Tags", value: TAG });
  if (parentId) {
    ops.push({
      op: "add",
      path: "/relations/-",
      value: { rel: "System.LinkTypes.Hierarchy-Reverse", url: `${await baseUrl()}_apis/wit/workItems/${parentId}` }
    });
  }
  const res = await request(`${await baseUrl()}${projectId}/_apis/wit/workitems/${encodeURIComponent("$" + type)}?${API}`, {
    method: "POST",
    headers: { "Content-Type": "application/json-patch+json" },
    body: JSON.stringify(ops)
  });
  return toLite(await res.json());
}

export async function updateWorkItem(projectId: string, id: number, fields: Record<string, unknown>): Promise<WorkItemLite> {
  const ops: PatchOp[] = Object.keys(fields).map(k => ({ op: "add", path: `/fields/${k}`, value: fields[k] }));
  const res = await request(`${await baseUrl()}${projectId}/_apis/wit/workitems/${id}?${API}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json-patch+json" },
    body: JSON.stringify(ops)
  });
  return toLite(await res.json());
}

export async function addComment(projectId: string, id: number, html: string): Promise<WorkItemComment> {
  const res = await request(`${await baseUrl()}${projectId}/_apis/wit/workItems/${id}/comments?${COMMENTS_API}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: html })
  });
  return res.json();
}

export async function listComments(projectId: string, id: number): Promise<WorkItemComment[]> {
  const res = await request(`${await baseUrl()}${projectId}/_apis/wit/workItems/${id}/comments?$top=200&${COMMENTS_API}`);
  const json = await res.json();
  return (json.comments || []).filter((c: WorkItemComment) => !c.isDeleted);
}

// ---- HTML helpers -------------------------------------------------------------------

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** @mention that makes Azure DevOps notify the user by e-mail. */
export function mention(id: string, name: string): string {
  return `<a href="#" data-vss-mention="version:2.0,${escapeHtml(id)}">@${escapeHtml(name)}</a>`;
}

export function textToHtml(s: string): string {
  return escapeHtml(s).replace(/\r?\n/g, "<br>");
}

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n"), "text/html");
  return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}
