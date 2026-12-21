import * as SDK from "azure-devops-extension-sdk";
import { CommonServiceIds, ILocationService } from "azure-devops-extension-api";

const API = "api-version=7.1";

export interface WikiInfo {
  id: string;
  name: string;
  type: "projectWiki" | "codeWiki";
  /** Branch for code wikis. */
  version?: string;
  repositoryId?: string;
  /** Folder of the wiki inside the repository (code wikis). */
  mappedPath?: string;
}

export interface WikiPageNode {
  path: string;
  order?: number;
  isParentPage?: boolean;
  subPages?: WikiPageNode[];
}

export interface WikiPageContent {
  path: string;
  content: string;
  eTag: string;
  remoteUrl?: string;
  /** Path of the page's file in the wiki repository. */
  gitItemPath?: string;
}

let baseUrlPromise: Promise<string> | undefined;

export async function baseUrl(): Promise<string> {
  if (!baseUrlPromise) {
    baseUrlPromise = SDK.getService<ILocationService>(CommonServiceIds.LocationService)
      .then(svc => svc.getServiceLocation())
      .then(url => (url.endsWith("/") ? url : url + "/"));
  }
  return baseUrlPromise;
}

export async function request(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await SDK.getAccessToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept", "application/json");
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body && body.message) message = body.message;
    } catch {
      /* ignore */
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res;
}

function versionQuery(wiki: WikiInfo): string {
  return wiki.type === "codeWiki" && wiki.version
    ? `&versionDescriptor.versionType=branch&versionDescriptor.version=${encodeURIComponent(wiki.version)}`
    : "";
}

export async function listWikis(projectId: string): Promise<WikiInfo[]> {
  const res = await request(`${await baseUrl()}${projectId}/_apis/wiki/wikis?${API}`);
  const json = await res.json();
  return (json.value || []).map((w: any) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    version: w.versions && w.versions[0] ? w.versions[0].version : undefined,
    repositoryId: w.repositoryId,
    mappedPath: w.mappedPath
  }));
}

export async function getPageTree(projectId: string, wiki: WikiInfo): Promise<WikiPageNode> {
  const url = `${await baseUrl()}${projectId}/_apis/wiki/wikis/${wiki.id}/pages?path=%2F&recursionLevel=full${versionQuery(wiki)}&${API}`;
  const res = await request(url);
  return res.json();
}

export async function getPage(projectId: string, wiki: WikiInfo, path: string): Promise<WikiPageContent> {
  const url = `${await baseUrl()}${projectId}/_apis/wiki/wikis/${wiki.id}/pages?path=${encodeURIComponent(path)}&includeContent=true${versionQuery(wiki)}&${API}`;
  const res = await request(url);
  const json = await res.json();
  return {
    path: json.path,
    content: json.content || "",
    eTag: res.headers.get("ETag") || "",
    remoteUrl: json.remoteUrl,
    gitItemPath: json.gitItemPath
  };
}

/** E-mail (or account name) of the author of the last commit that changed the page file. */
export async function lastPageAuthor(projectId: string, wiki: WikiInfo, gitItemPath: string): Promise<string | undefined> {
  if (!wiki.repositoryId || !gitItemPath) return undefined;
  const version = wiki.version ? `&searchCriteria.itemVersion.version=${encodeURIComponent(wiki.version)}` : "";
  const res = await request(
    `${await baseUrl()}${projectId}/_apis/git/repositories/${wiki.repositoryId}/commits?searchCriteria.itemPath=${encodeURIComponent(gitItemPath)}&searchCriteria.$top=1${version}&${API}`
  );
  const json = await res.json();
  const c = json.value && json.value[0];
  return c && c.author ? c.author.email || undefined : undefined;
}

/** Updates the page. Throws with status 412 if the page changed since eTag was read. */
export async function updatePage(
  projectId: string,
  wiki: WikiInfo,
  path: string,
  content: string,
  eTag: string,
  comment: string
): Promise<WikiPageContent> {
  const url = `${await baseUrl()}${projectId}/_apis/wiki/wikis/${wiki.id}/pages?path=${encodeURIComponent(path)}&comment=${encodeURIComponent(comment)}${versionQuery(wiki)}&${API}`;
  const res = await request(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "If-Match": eTag },
    body: JSON.stringify({ content })
  });
  const json = await res.json();
  return { path: json.path, content: json.content || content, eTag: res.headers.get("ETag") || "", remoteUrl: json.remoteUrl };
}

export function flattenTree(node: WikiPageNode, depth = 0, out: { path: string; depth: number }[] = []) {
  if (node.path !== "/") out.push({ path: node.path, depth });
  const children = [...(node.subPages || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  children.forEach(c => flattenTree(c, node.path === "/" ? 0 : depth + 1, out));
  return out;
}

/** Loads an attachment / image stored in the wiki repository and returns an object URL. */
export async function loadRepoFile(projectId: string, wiki: WikiInfo, path: string): Promise<string> {
  if (!wiki.repositoryId) throw new Error("No repository");
  let full = path.startsWith("/") ? path : "/" + path;
  if (wiki.type === "codeWiki" && wiki.mappedPath && wiki.mappedPath !== "/") full = wiki.mappedPath.replace(/\/$/, "") + full;
  const version = wiki.type === "codeWiki" && wiki.version ? `&versionDescriptor.versionType=branch&versionDescriptor.version=${encodeURIComponent(wiki.version)}` : "";
  const token = await SDK.getAccessToken();
  const res = await fetch(
    `${await baseUrl()}${projectId}/_apis/git/repositories/${wiki.repositoryId}/items?path=${encodeURIComponent(full)}&$format=octetStream${version}&${API}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw new Error(String(res.status));
  // the API answers application/octet-stream: browsers render SVG in <img> only with its real type
  const blob = await res.blob();
  const ext = (full.split(".").pop() || "").toLowerCase();
  const types: Record<string, string> = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
  return URL.createObjectURL(types[ext] ? new Blob([blob], { type: types[ext] }) : blob);
}

const PROJECT_NAMESPACE = "52d39943-cb85-4d7f-8fa8-c6baac873819";
/** GENERIC_WRITE on the Project namespace = "Edit project-level information" (project administrators). */
const PROJECT_GENERIC_WRITE = 2;

/** True when the current user is a project (or organization) administrator. */
export async function isProjectAdmin(projectId: string): Promise<boolean> {
  try {
    const res = await request(`${await baseUrl()}_apis/security/permissionevaluationbatch?${API}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        alwaysAllowAdministrators: true,
        evaluations: [
          { securityNamespaceId: PROJECT_NAMESPACE, token: `$PROJECT:vstfs:///Classification/TeamProject/${projectId}`, permissions: PROJECT_GENERIC_WRITE }
        ]
      })
    });
    const json = await res.json();
    const value = !!(json.evaluations && json.evaluations[0] && json.evaluations[0].value);
    return value;
  } catch (e) {
    console.warn("[WikiReview] project admin check failed", e);
    return false;
  }
}
