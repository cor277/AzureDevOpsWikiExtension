import * as React from "react";
import * as SDK from "azure-devops-extension-sdk";
import { CommonServiceIds, IHostNavigationService, IProjectPageService } from "azure-devops-extension-api";
import { Button } from "azure-devops-ui/Button";
import { Spinner, SpinnerSize } from "azure-devops-ui/Spinner";

import { CommentThread, PageDoc, PageKey, ReviewSettings, Revision, DEFAULT_SETTINGS, isGeneratedPage } from "../services/models";
import { PageRoles, isReviewer as userIsReviewer, resolveReviewer, resolveRoles } from "../services/roles";
import { PageRolesBar, PageRolesDialog, PageRolesValue, isOverdue } from "../components/Roles";
import { WikiInfo, baseUrl, flattenTree, getPage, getPageTree, isProjectAdmin, lastPageAuthor, listWikis, loadRepoFile } from "../services/wikiService";
import { SyncContext, closeForDeletion, syncPage } from "../services/workItemSync";
import * as store from "../services/reviewStore";
import { applyRevision, isApproved, occurrenceIndexes } from "../services/revisionLogic";
import { applyTrackChanges, highlightQuote, renderMarkdown } from "../components/markdown";
import { CommentsPanel } from "../components/CommentsPanel";
import { RevisionsPanel } from "../components/RevisionsPanel";
import { SettingsDialog, SuggestDialog, SuggestResult } from "../components/Dialogs";
import { t } from "../i18n";

interface PageState {
  path: string;
  content: string;
  eTag: string;
  gitItemPath?: string;
}

interface SelectionPopup {
  text: string;
  /** Index of this occurrence of `text` within the rendered page (0-based). */
  occurrence: number;
  x: number;
  y: number;
}

type Dialog = { kind: "suggest"; selection: string; occurrence: number } | { kind: "settings" } | { kind: "roles" } | undefined;

/** Deep link parameters of the hub URL: ?wiki=<id or name>&path=<page path>&thread=<comment / revision id>. */
interface DeepLink {
  wiki?: string;
  path?: string;
  thread?: string;
}

const HUB_CONTRIBUTION = "wiki-review-hub";

/** URL of the hub opening a page (and optionally a thread). */
export async function hubLink(projectName: string, wikiId: string, path: string, thread?: string): Promise<string> {
  const ext = SDK.getExtensionContext();
  const q = `wiki=${encodeURIComponent(wikiId)}&path=${encodeURIComponent(path)}` + (thread ? `&thread=${encodeURIComponent(thread)}` : "");
  return `${await baseUrl()}${encodeURIComponent(projectName)}/_apps/hub/${ext.publisherId}.${ext.extensionId}.${HUB_CONTRIBUTION}?${q}`;
}

async function navService() {
  return SDK.getService<IHostNavigationService>(CommonServiceIds.HostNavigationService);
}

export function App() {
  const me = React.useMemo(() => store.currentUser(), []);
  const [project, setProject] = React.useState<{ id: string; name: string }>();
  const [wikis, setWikis] = React.useState<WikiInfo[]>([]);
  const [wiki, setWiki] = React.useState<WikiInfo>();
  const [pages, setPages] = React.useState<{ path: string; depth: number }[]>([]);
  const [pageFilter, setPageFilter] = React.useState("");
  const [page, setPage] = React.useState<PageState>();
  const [loadingPage, setLoadingPage] = React.useState(false);
  const [comments, setComments] = React.useState<CommentThread[]>([]);
  const [revisions, setRevisions] = React.useState<Revision[]>([]);
  const [counts, setCounts] = React.useState<Record<string, { c: number; r: number }>>({});
  const [settings, setSettings] = React.useState<ReviewSettings>(DEFAULT_SETTINGS);
  const [isAdmin, setIsAdmin] = React.useState(false);
  const [tab, setTab] = React.useState<"comments" | "revisions">("comments");
  const [draftQuote, setDraftQuote] = React.useState<string>();
  const [popup, setPopup] = React.useState<SelectionPopup>();
  const [dialog, setDialog] = React.useState<Dialog>();
  const [showChanges, setShowChanges] = React.useState(true);
  const [selectedComment, setSelectedComment] = React.useState<string>();
  const [selectedRevision, setSelectedRevision] = React.useState<string>();
  const [error, setError] = React.useState<string>();
  const [info, setInfo] = React.useState<string>();
  const [syncErrors, setSyncErrors] = React.useState<Record<string, string>>({});
  const [orphanIds, setOrphanIds] = React.useState<string[]>([]);
  const deepLink = React.useRef<DeepLink>();
  const [pageDoc, setPageDoc] = React.useState<PageDoc>();
  const [roles, setRoles] = React.useState<PageRoles>();
  const [pageDocs, setPageDocs] = React.useState<Record<string, PageDoc>>({});
  const [navWidth, setNavWidth] = React.useState<number | undefined>(() => {
    const v = parseInt(localStorage.getItem("wr-nav-width") || "", 10);
    return v > 0 ? v : undefined;
  });

  // page tree: expanded folders, remembered per wiki (nothing stored = only top-level pages shown)
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const saveExpanded = (next: Set<string>) => {
    setExpanded(next);
    if (wiki) localStorage.setItem(`wr-expanded-${wiki.id}`, JSON.stringify([...next]));
  };
  const toggleExpanded = (path: string) => {
    const next = new Set(expanded);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    saveExpanded(next);
  };
  React.useEffect(() => {
    if (!wiki) return;
    try {
      setExpanded(new Set(JSON.parse(localStorage.getItem(`wr-expanded-${wiki.id}`) || "[]")));
    } catch {
      setExpanded(new Set());
    }
  }, [wiki]);
  // the open page is always visible: expand its ancestors
  React.useEffect(() => {
    if (!page) return;
    const parts = page.path.split("/").filter(Boolean);
    const missing: string[] = [];
    for (let i = 1; i < parts.length; i++) {
      const anc = "/" + parts.slice(0, i).join("/");
      if (!expanded.has(anc)) missing.push(anc);
    }
    if (missing.length) saveExpanded(new Set([...expanded, ...missing]));
  }, [page?.path]);

  const [sideOpen, setSideOpen] = React.useState<boolean>(() => localStorage.getItem("wr-side-hidden") !== "1");
  const toggleSide = (open: boolean, which?: "comments" | "revisions") => {
    setSideOpen(open);
    if (which) setTab(which);
    if (open) localStorage.removeItem("wr-side-hidden");
    else localStorage.setItem("wr-side-hidden", "1");
  };

  // a hidden panel reopens when something needs it: a highlight is clicked, a comment is started, a deep link selects an item
  React.useEffect(() => {
    if (draftQuote || selectedComment || selectedRevision) setSideOpen(true);
  }, [draftQuote, selectedComment, selectedRevision]);

  /** Drag the border of the page list to resize it (width remembered per browser). */
  const startNavResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const nav = (e.currentTarget as HTMLElement).previousElementSibling as HTMLElement | null;
    const startX = e.clientX;
    const startW = nav ? nav.getBoundingClientRect().width : 260;
    let last = startW;
    const move = (ev: MouseEvent) => {
      last = Math.min(700, Math.max(160, startW + ev.clientX - startX));
      setNavWidth(last);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("wr-resizing");
      localStorage.setItem("wr-nav-width", String(Math.round(last)));
    };
    document.body.classList.add("wr-resizing");
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const contentRef = React.useRef<HTMLDivElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const report = (e: any) => {
    console.error(e);
    setError(e && e.message ? e.message : String(e));
  };

  const pageKey = (): PageKey | undefined => (project && wiki && page ? { projectId: project.id, wikiId: wiki.id, path: page.path } : undefined);

  // ---- bootstrap -------------------------------------------------------------
  React.useEffect(() => {
    (async () => {
      const svc = await SDK.getService<IProjectPageService>(CommonServiceIds.ProjectPageService);
      const p = await svc.getProject();
      if (!p) throw new Error(t("projectNotFound"));
      const params = await (await navService()).getQueryParams().catch(() => ({} as Record<string, string>));
      if (params.path || params.thread) deepLink.current = { wiki: params.wiki, path: params.path, thread: params.thread };
      setProject({ id: p.id, name: p.name });
      const [ws, st, admin] = await Promise.all([listWikis(p.id), store.getSettings(p.id), isProjectAdmin(p.id)]);
      setSettings(st);
      setIsAdmin(admin);
      setWikis(ws);
      const linked = deepLink.current?.wiki?.toLowerCase();
      const remembered = localStorage.getItem(`wr-wiki-${p.id}`);
      setWiki(
        (linked && ws.find(w => w.id.toLowerCase() === linked || w.name.toLowerCase() === linked)) ||
          ws.find(w => w.id === remembered) ||
          ws.find(w => w.type === "projectWiki") ||
          ws[0]
      );
    })().catch(report);
  }, []);

  // ---- wiki changed: load tree --------------------------------------------------
  React.useEffect(() => {
    if (!project || !wiki) return;
    localStorage.setItem(`wr-wiki-${project.id}`, wiki.id);
    setPage(undefined);
    getPageTree(project.id, wiki)
      .then(tree => {
        const flat = flattenTree(tree);
        setPages(flat);
        const link = deepLink.current;
        deepLink.current = undefined;
        const norm = (x: string) => x.toLowerCase().replace(/\/+$/, "");
        const linked = link && link.path ? flat.find(p => norm(p.path) === norm(link.path!)) : undefined;
        if (link && link.path && !linked) setError(t("pageNotFound", { path: link.path }));
        const remembered = localStorage.getItem(`wr-page-${wiki.id}`);
        const first = linked || flat.find(p => p.path === remembered) || flat[0];
        if (first) openPage(first.path, linked ? link!.thread : undefined);
      })
      .catch(report);
    refreshCounts();
  }, [project, wiki]);

  const refreshCounts = React.useCallback(async () => {
    if (!project || !wiki) return;
    try {
      const [cs, rs, docs] = await Promise.all([store.getAllComments(project.id), store.getAllRevisions(project.id), store.getAllPageDocs(project.id)]);
      const byPath: Record<string, PageDoc> = {};
      docs.filter(d => d.wikiId === wiki.id).forEach(d => (byPath[d.path] = d));
      setPageDocs(byPath);
      const map: Record<string, { c: number; r: number }> = {};
      const get = (p: string) => (map[p] = map[p] || { c: 0, r: 0 });
      cs.filter(c => c.wikiId === wiki.id && c.status === "active").forEach(c => get(c.path).c++);
      rs.filter(r => r.wikiId === wiki.id && (r.status === "pending" || r.status === "accepted")).forEach(r => get(r.path).r++);
      setCounts(map);
    } catch (e) {
      report(e);
    }
  }, [project, wiki]);

  // ---- page --------------------------------------------------------------------
  // ---- board sync ------------------------------------------------------------------
  const syncCtx = React.useMemo<SyncContext | undefined>(
    () =>
      project && wiki && settings.workItems.enabled
        ? { project, wiki, settings, me, link: (path, itemId) => hubLink(project.name, wiki.id, path, itemId) }
        : undefined,
    [project, wiki, settings]
  );

  /** Mirrors the page's comments / revisions to the board in the background. */
  const runSync = async (key: PageKey | undefined, opts: { onlyId?: string; withImport?: boolean } = {}) => {
    if (!syncCtx || !key) return;
    try {
      const res = await syncPage(syncCtx, key, opts);
      if (Object.keys(res.errors).length) console.warn("[WikiReview] board sync", res.errors);
      setSyncErrors(prev => {
        const next = opts.onlyId ? { ...prev } : {};
        if (opts.onlyId) delete next[opts.onlyId];
        delete next.page;
        return { ...next, ...res.errors };
      });
      if (res.changed && currentPath.current === key.path) {
        const [cs, rs] = await Promise.all([store.getComments(key), store.getRevisions(key)]);
        if (currentPath.current === key.path) {
          setComments(cs);
          setRevisions(rs);
        }
      }
    } catch (e: any) {
      setSyncErrors(prev => ({ ...prev, page: e && e.message ? e.message : String(e) }));
    }
  };
  const currentPath = React.useRef<string>();

  // organization URL, to build plain work item links
  const [orgUrl, setOrgUrl] = React.useState("");
  React.useEffect(() => {
    baseUrl().then(setOrgUrl).catch(() => undefined);
  }, []);
  const workItemHref = (id: number) => (orgUrl && project ? `${orgUrl}${encodeURIComponent(project.name)}/_workitems/edit/${id}` : "");

  /** Roles of the page: page overrides (page document) + rules + default owner / last author. */
  const loadRoles = async (key: PageKey, gitItemPath?: string, s: ReviewSettings = settings) => {
    if (!wiki) return;
    const doc = await store.findPageDoc(key);
    const r = await resolveRoles(s, key.path, doc, () => (gitItemPath ? lastPageAuthor(key.projectId, wiki, gitItemPath) : Promise.resolve(undefined)));
    if (currentPath.current === key.path) {
      setPageDoc(doc);
      setRoles(r);
    }
  };

  const openPage = async (path: string, thread?: string) => {
    if (!project || !wiki) return;
    currentPath.current = path;
    setLoadingPage(true);
    setPopup(undefined);
    setDraftQuote(undefined);
    setSelectedComment(undefined);
    setSelectedRevision(undefined);
    try {
      localStorage.setItem(`wr-page-${wiki.id}`, path);
      const key = { projectId: project.id, wikiId: wiki.id, path };
      const [p, cs, rs] = await Promise.all([getPage(project.id, wiki, path), store.getComments(key), store.getRevisions(key)]);
      setPage({ path: p.path || path, content: p.content, eTag: p.eTag, gitItemPath: p.gitItemPath });
      setComments(cs);
      setRevisions(rs);
      setSyncErrors({});
      setRoles(undefined);
      setPageDoc(undefined);
      loadRoles(key, p.gitItemPath).catch(report);
      scrollRef.current?.scrollTo(0, 0);
      if (thread) {
        if (cs.some(c => c.id === thread)) {
          setTab("comments");
          setSelectedComment(thread);
        } else if (rs.some(r => r.id === thread)) {
          setTab("revisions");
          setSelectedRevision(thread);
        } else setError(t("threadNotFound"));
      }
      navService()
        .then(n => n.setQueryParams({ wiki: wiki.id, path: p.path || path, thread: thread || "" }))
        .catch(() => undefined);
      runSync(key, { withImport: true });
    } catch (e) {
      report(e);
    } finally {
      setLoadingPage(false);
    }
  };

  const reloadReviewData = async (reloadContent = false) => {
    const key = pageKey();
    if (!key || !project || !wiki) return;
    const [cs, rs] = await Promise.all([store.getComments(key), store.getRevisions(key)]);
    setComments(cs);
    setRevisions(rs);
    if (reloadContent) {
      const p = await getPage(project.id, wiki, key.path);
      setPage({ path: key.path, content: p.content, eTag: p.eTag, gitItemPath: p.gitItemPath });
    }
    refreshCounts();
  };

  // ---- rendering + highlights -------------------------------------------------------
  const pendingRevisions = revisions.filter(r => r.status === "pending" || r.status === "accepted");
  const html = React.useMemo(() => {
    if (!page) return "";
    const src = showChanges ? applyTrackChanges(page.content, pendingRevisions) : page.content;
    return renderMarkdown(src);
  }, [page, showChanges, revisions]);

  React.useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    el.innerHTML = html;
    const missing = comments
      .filter(c => c.status === "active" && c.quote)
      .filter(c => !highlightQuote(el, c.quote, "wr-mark" + (c.id === selectedComment ? " wr-mark-selected" : ""), c.id))
      .map(c => c.id);
    if (!loadingPage && page) setOrphanIds(prev => (prev.join() === missing.join() ? prev : missing));
    if (draftQuote) highlightQuote(el, draftQuote, "wr-mark wr-mark-draft", "draft");
    el.querySelectorAll<HTMLElement>("[data-rev]").forEach(n => n.classList.toggle("wr-rev-selected", n.dataset.rev === selectedRevision));
    // images stored in the wiki repository need authentication
    if (project && wiki) {
      el.querySelectorAll<HTMLImageElement>("img").forEach(img => {
        const src = img.getAttribute("src") || "";
        if (!src || /^(https?:|data:|blob:)/i.test(src)) return;
        const clean = decodeURIComponent(src.split(/[?#]/)[0]).replace(/^\.\//, "");
        loadRepoFile(project.id, wiki, clean).then(u => (img.src = u)).catch(() => undefined);
      });
    }
  }, [html, comments, selectedComment, selectedRevision, draftQuote, loadingPage]);

  // scroll the selected card into view (e.g. opened from a deep link)
  React.useEffect(() => {
    const id = selectedComment || selectedRevision;
    if (!id) return;
    const timer = window.setTimeout(() => document.querySelector(`[data-card="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
    return () => window.clearTimeout(timer);
  }, [selectedComment, selectedRevision, tab]);

  // scroll to the selected comment's highlight
  React.useEffect(() => {
    if (!selectedComment || !contentRef.current) return;
    const m = contentRef.current.querySelector<HTMLElement>(`mark[data-comment="${selectedComment}"]`);
    m?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [selectedComment]);

  React.useEffect(() => {
    if (!selectedRevision || !contentRef.current) return;
    const m = contentRef.current.querySelector<HTMLElement>(`[data-rev="${selectedRevision}"]`);
    m?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [selectedRevision]);

  const onContentMouseUp = () => {
    const sel = window.getSelection();
    const container = scrollRef.current;
    if (!sel || sel.isCollapsed || !container || !contentRef.current) {
      setPopup(undefined);
      return;
    }
    const text = sel.toString().trim();
    if (!text || !contentRef.current.contains(sel.anchorNode)) {
      setPopup(undefined);
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const host = container.getBoundingClientRect();
    // how many times the selected text appears before the selection (rendered text, whitespace-insensitive)
    const pre = document.createRange();
    pre.setStart(contentRef.current, 0);
    pre.setEnd(range.startContainer, range.startOffset);
    const squash = (t: string) => t.replace(/\s+/g, "");
    const occurrence = occurrenceIndexes(squash(pre.toString()), squash(text)).length;
    setPopup({ text, occurrence, x: rect.left - host.left + rect.width / 2, y: rect.top - host.top + container.scrollTop - 8 });
  };

  const onContentClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const mark = target.closest("mark[data-comment]") as HTMLElement | null;
    if (mark && mark.dataset.comment !== "draft") {
      setTab("comments");
      setSelectedComment(mark.dataset.comment);
      return;
    }
    const rev = target.closest("[data-rev]") as HTMLElement | null;
    if (rev) {
      setTab("revisions");
      setSelectedRevision(rev.dataset.rev);
      return;
    }
    const a = target.closest("a") as HTMLAnchorElement | null;
    if (a) {
      const href = a.getAttribute("href") || "";
      e.preventDefault();
      if (/^(https?:|mailto:)/i.test(href)) {
        window.open(href, "_blank", "noopener");
      } else if (/(^|\/)\.attachments\//i.test(href) && project && wiki) {
        // wiki attachment (e.g. the SVG of a diagram): needs authentication, open it as a blob
        const tab = window.open("", "_blank");
        const clean = decodeURIComponent(href.split(/[?#]/)[0]).replace(/^\.\//, "");
        loadRepoFile(project.id, wiki, clean)
          .then(u => (tab ? (tab.location.href = u) : window.open(u, "_blank")))
          .catch(err => {
            tab?.close();
            report(err);
          });
      } else if (href.startsWith("#")) {
        contentRef.current?.querySelector(href)?.scrollIntoView();
      } else {
        // relative wiki link: /Parent/Child-Page or ./Child
        let path = decodeURIComponent(href.split(/[?#]/)[0]).replace(/\.md$/i, "").replace(/-/g, " ");
        if (!path.startsWith("/") && page) path = page.path.replace(/\/[^/]*$/, "") + "/" + path.replace(/^\.\//, "");
        const match = pages.find(p => p.path.toLowerCase() === path.toLowerCase());
        if (match) openPage(match.path);
      }
    }
  };

  // ---- comment actions ------------------------------------------------------------------
  const startComment = (quote: string) => {
    setPopup(undefined);
    window.getSelection()?.removeAllRanges();
    setTab("comments");
    setSelectedComment(undefined);
    setDraftQuote(quote);
  };

  const createComment = async (quote: string, text: string) => {
    const key = pageKey();
    if (!key) return;
    try {
      const c: CommentThread = {
        ...key,
        id: store.newId(),
        kind: "comment",
        quote,
        author: me,
        text,
        createdAt: new Date().toISOString(),
        status: "active",
        replies: []
      };
      await store.saveComment(c);
      setDraftQuote(undefined);
      await reloadReviewData();
      setSelectedComment(c.id);
      runSync(key, { onlyId: c.id });
    } catch (e) {
      report(e);
    }
  };

  const replyComment = async (c: CommentThread, text: string) => {
    try {
      await store.mutateComment(c.projectId, c.id, d => ({
        ...d,
        replies: [...d.replies, { id: store.newId(), author: me, text, createdAt: new Date().toISOString() }]
      }));
      await reloadReviewData();
      runSync(pageKey(), { onlyId: c.id });
    } catch (e) {
      report(e);
    }
  };

  const toggleResolve = async (c: CommentThread) => {
    try {
      await store.mutateComment(c.projectId, c.id, d =>
        d.status === "active"
          ? { ...d, status: "resolved", resolvedBy: me, resolvedAt: new Date().toISOString() }
          : { ...d, status: "active", resolvedBy: undefined, resolvedAt: undefined }
      );
      await reloadReviewData();
      runSync(pageKey(), { onlyId: c.id });
    } catch (e) {
      report(e);
    }
  };

  const deleteComment = async (c: CommentThread) => {
    try {
      if (syncCtx) await closeForDeletion(syncCtx, c).catch(e => console.warn("[WikiReview] board sync", e));
      await store.deleteComment(c);
      await reloadReviewData();
      runSync(pageKey(), { onlyId: c.id });
    } catch (e) {
      report(e);
    }
  };

  // ---- revision actions ----------------------------------------------------------------
  const createRevision = async (partial: Partial<Revision>) => {
    const key = pageKey();
    if (!key || !page) return;
    const r: Revision = {
      ...key,
      id: store.newId(),
      kind: "revision",
      type: "replace",
      title: "",
      author: me,
      createdAt: new Date().toISOString(),
      baseETag: page.eTag,
      status: "pending",
      votes: [],
      replies: [],
      ...partial
    };
    await store.saveRevision(r);
    setDialog(undefined);
    setTab("revisions");
    await reloadReviewData();
    setSelectedRevision(r.id);
    setInfo(t("revisionSubmitted"));
    runSync(key, { onlyId: r.id });
  };

  const submitSuggestion = async (s: SuggestResult) => {
    try {
      await createRevision({ type: "replace", ...s });
    } catch (e) {
      report(e);
    }
  };

  const generated = !!page && isGeneratedPage(settings, page.path);

  const doApply = async (r: Revision) => {
    if (!wiki) return;
    if (isGeneratedPage(settings, r.path)) {
      // generated page: never written, the change waits to be carried into the model
      await store.mutateRevision(r.projectId, r.id, d =>
        d.status === "pending" ? { ...d, status: "accepted", acceptedBy: me, acceptedAt: new Date().toISOString() } : d
      );
      setInfo(t("revisionAccepted", { title: r.title }));
      await reloadReviewData();
    } else {
      const result = await applyRevision(r, wiki);
      if (result.status === "applied") setInfo(t("revisionApplied", { title: r.title }));
      else setError(result.statusMessage || t("cannotApply"));
      await reloadReviewData(true);
    }
    runSync(pageKey(), { onlyId: r.id });
  };

  const vote = async (r: Revision, v: "approved" | "rejected" | undefined) => {
    try {
      const updated = await store.mutateRevision(r.projectId, r.id, d => {
        const votes = d.votes.filter(x => x.user.id !== me.id);
        if (v) votes.push({ user: me, vote: v, at: new Date().toISOString() });
        return { ...d, votes };
      });
      const generatedPage = isGeneratedPage(settings, updated.path);
      if (v === "approved" && (settings.autoApply || generatedPage) && updated.status === "pending" && isApproved(updated, settings, roles)) {
        await doApply(updated);
      } else {
        await reloadReviewData();
      }
    } catch (e) {
      report(e);
    }
  };

  const apply = async (r: Revision) => {
    try {
      await doApply(r);
    } catch (e) {
      report(e);
    }
  };

  const closeRevision = async (r: Revision, status: "withdrawn" | "rejected") => {
    try {
      await store.mutateRevision(r.projectId, r.id, d => ({ ...d, status, closedBy: me, closedAt: new Date().toISOString() }));
      await reloadReviewData();
      runSync(pageKey(), { onlyId: r.id });
    } catch (e) {
      report(e);
    }
  };

  const replyRevision = async (r: Revision, text: string) => {
    try {
      await store.mutateRevision(r.projectId, r.id, d => ({
        ...d,
        replies: [...d.replies, { id: store.newId(), author: me, text, createdAt: new Date().toISOString() }]
      }));
      await reloadReviewData();
      runSync(pageKey(), { onlyId: r.id });
    } catch (e) {
      report(e);
    }
  };

  const saveSettings = async (s: ReviewSettings) => {
    if (!project || !isAdmin) return;
    try {
      const saved = await store.saveSettings(project.id, s);
      setSettings(saved);
      setDialog(undefined);
      const key = pageKey();
      if (key) loadRoles(key, page?.gitItemPath, saved).catch(report);
    } catch (e) {
      report(e);
    }
  };

  // ---- page roles ---------------------------------------------------------------------
  const saveRoles = async (v: PageRolesValue) => {
    const key = pageKey();
    if (!key || !isAdmin) return;
    try {
      await store.getPageDoc(key);
      await store.mutatePageDoc(key, d => {
        const reviewerChanged = (d.reviewer || "").toLowerCase() !== v.reviewer.toLowerCase();
        return {
          ...d,
          owner: v.owner || undefined,
          reviewer: v.reviewer || undefined,
          reviewDue: v.reviewDue || undefined,
          approvers: v.approvers.length ? v.approvers : undefined,
          requiredApprovals: v.requiredApprovals,
          ...(reviewerChanged
            ? { reviewAssignedBy: v.reviewer ? me : undefined, reviewAssignedAt: v.reviewer ? new Date().toISOString() : undefined, reviewDone: undefined }
            : {})
        };
      });
      setDialog(undefined);
      await loadRoles(key, page?.gitItemPath);
      refreshCounts();
      runSync(key);
    } catch (e) {
      report(e);
    }
  };

  const setReviewDone = async (done: boolean) => {
    const key = pageKey();
    if (!key || !roles || !(isAdmin || userIsReviewer(roles, me))) return;
    try {
      await store.getPageDoc(key);
      await store.mutatePageDoc(key, d => ({ ...d, reviewDone: done ? { by: me, at: new Date().toISOString() } : undefined }));
      await loadRoles(key, page?.gitItemPath);
      refreshCounts();
      runSync(key);
    } catch (e) {
      report(e);
    }
  };

  // ---- render -------------------------------------------------------------------------
  const hasChildren = React.useMemo(() => {
    const set = new Set<string>();
    pages.forEach(p => {
      const i = p.path.lastIndexOf("/");
      if (i > 0) set.add(p.path.slice(0, i));
    });
    return set;
  }, [pages]);
  const isShown = (path: string) => {
    const parts = path.split("/").filter(Boolean);
    for (let i = 1; i < parts.length; i++) if (!expanded.has("/" + parts.slice(0, i).join("/"))) return false;
    return true;
  };
  /**
   * Badges of a page in the list. A collapsed page also sums up its hidden sub-pages, so a review or pending
   * work further down stays visible (dashed outline = includes sub-pages).
   */
  const renderNavBadges = (path: string) => {
    const folded = !pageFilter && hasChildren.has(path) && !expanded.has(path);
    const paths = folded ? pages.filter(x => x.path === path || x.path.startsWith(path + "/")).map(x => x.path) : [path];
    let r = 0, c = 0, inReview = 0, late = 0, done = 0;
    const names: string[] = [];
    paths.forEach(x => {
      const cnt = counts[x];
      if (cnt) { r += cnt.r; c += cnt.c; }
      const doc = pageDocs[x];
      const reviewer = resolveReviewer(settings, x, doc);
      if (!reviewer) return;
      if (doc?.reviewDone) done++;
      else {
        inReview++;
        if (isOverdue({ reviewer, reviewDue: doc?.reviewDue, reviewDone: doc?.reviewDone })) late++;
      }
      if (!names.includes(reviewer)) names.push(reviewer);
    });
    const agg = folded ? " wr-badge-agg" : "";
    const sub = folded ? " " + t("inSubPages") : "";
    const reviewTitle = !folded
      ? t("reviewerBadge", { name: names[0] || "" })
      : t("reviewsSummary", { open: inReview, late, done, names: names.join(", ") });
    return (
      <>
        {inReview + done > 0 && (
          <span
            className={"wr-badge wr-badge-reviewer" + (late ? " wr-badge-late" : inReview ? "" : " wr-badge-done") + agg}
            title={reviewTitle}
          >
            {inReview ? "R" : "✓"}
          </span>
        )}
        {r > 0 && <span className={"wr-badge wr-badge-rev" + agg} title={t("pendingRevisionsBadge") + sub}>{r}</span>}
        {c > 0 && <span className={"wr-badge" + agg} title={t("activeCommentsBadge") + sub}>{c}</span>}
      </>
    );
  };

  const visiblePages = pageFilter ? pages.filter(p => p.path.toLowerCase().includes(pageFilter.toLowerCase())) : pages.filter(p => isShown(p.path));
  const activeComments = comments.filter(c => c.status === "active").length;

  if (!project) {
    return (
      <div className="wr-center">
        {error ? <div className="wr-error">{error}</div> : <Spinner size={SpinnerSize.large} label={t("loading")} />}
      </div>
    );
  }

  return (
    <div className="wr-root">
      <header className="wr-header">
        <h1>{t("appTitle")}</h1>
        <select
          value={wiki?.id || ""}
          onChange={e => setWiki(wikis.find(w => w.id === e.target.value))}
          aria-label={t("wiki")}
        >
          {wikis.map(w => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <div className="wr-spacer" />
        <label className="wr-check wr-inline">
          <input type="checkbox" checked={showChanges} onChange={e => setShowChanges(e.target.checked)} />
          {t("showChanges")}
        </label>
        <Button text={t("refresh")} iconProps={{ iconName: "Refresh" }} subtle onClick={() => page && openPage(page.path)} />
        {isAdmin ? (
          <Button text={t("settings")} iconProps={{ iconName: "Settings" }} subtle onClick={() => setDialog({ kind: "settings" })} />
        ) : (
          <span
            className="wr-meta"
            title={t("settingsAdminOnly")}
          >
            {t("requiredApprovalsReadonly", { n: Math.max(1, settings.requiredApprovals) })}
            {settings.allowSelfApproval ? t("selfApprovalAllowed") : ""}
          </span>
        )}
        <span className="wr-version" title={t("versionTitle")}>v{SDK.getExtensionContext().version}</span>
      </header>

      {error && (
        <div className="wr-banner wr-banner-error">
          {error}
          <button className="wr-icon-btn" onClick={() => setError(undefined)} aria-label={t("close")}>✕</button>
        </div>
      )}
      {info && (
        <div className="wr-banner wr-banner-info">
          {info}
          <button className="wr-icon-btn" onClick={() => setInfo(undefined)} aria-label={t("close")}>✕</button>
        </div>
      )}

      <div className="wr-body">
        <nav className="wr-nav" style={navWidth ? { width: navWidth } : undefined}>
          <input className="wr-search" placeholder={t("filterPages")} value={pageFilter} onChange={e => setPageFilter(e.target.value)} />
          <ul>
            {visiblePages.map(p => {
              const name = p.path.split("/").pop();
              return (
                <li key={p.path}>
                  <button
                    className={"wr-nav-item" + (page?.path === p.path ? " active" : "")}
                    style={{ paddingLeft: 4 + (pageFilter ? 0 : p.depth * 14) }}
                    onClick={() => openPage(p.path)}
                    title={p.path}
                  >
                    {!pageFilter && (
                      hasChildren.has(p.path) ? (
                        <span
                          className={"wr-twisty" + (expanded.has(p.path) ? " open" : "")}
                          role="button"
                          aria-label={expanded.has(p.path) ? t("collapse") : t("expand")}
                          aria-expanded={expanded.has(p.path)}
                          onClick={e => {
                            e.stopPropagation();
                            toggleExpanded(p.path);
                          }}
                        />
                      ) : (
                        <span className="wr-twisty-space" />
                      )
                    )}
                    <span className="wr-nav-name">
                      {name}
                      {pageFilter && <span className="wr-nav-parent">{p.path.slice(0, p.path.length - (name || "").length - 1) || "/"}</span>}
                    </span>
                    {renderNavBadges(p.path)}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div
          className="wr-splitter"
          onMouseDown={startNavResize}
          onDoubleClick={() => {
            setNavWidth(undefined);
            localStorage.removeItem("wr-nav-width");
          }}
          role="separator"
          aria-orientation="vertical"
          title={t("resizePages")}
        />
        <main className="wr-main" ref={scrollRef} onMouseUp={onContentMouseUp}>
          {loadingPage && <div className="wr-center"><Spinner size={SpinnerSize.large} /></div>}
          {!loadingPage && page && (
            <div className="wr-page-head">
              <h2>{page.path.split("/").pop()}</h2>
              <div className="wr-spacer" />
              {syncErrors.page && (
                <span className="wr-wi-error-text">⚠ {t("wiSyncError", { error: syncErrors.page })}</span>
              )}
            </div>
          )}
          {!loadingPage && page && roles && (
            <PageRolesBar
              roles={roles}
              isAdmin={isAdmin}
              isReviewer={userIsReviewer(roles, me)}
              onEdit={() => setDialog({ kind: "roles" })}
              onReviewDone={setReviewDone}
            />
          )}
          {!loadingPage && page && generated && <div className="wr-banner-generated">{t("generatedBanner")}</div>}
          {/* always mounted: the content is written into it by a layout effect */}
          <article
            className="wr-markdown"
            ref={contentRef}
            onClick={onContentClick}
            style={{ display: !loadingPage && page ? undefined : "none" }}
          />
          {!loadingPage && !page && pages.length === 0 && <div className="wr-empty">{t("noPages")}</div>}
          {popup && (
            <div className="wr-popup" style={{ left: popup.x, top: popup.y }} onMouseUp={e => e.stopPropagation()}>
              <button onMouseDown={e => e.preventDefault()} onClick={() => startComment(popup.text)}>{t("popupComment")}</button>
              <button
                onMouseDown={e => e.preventDefault()}
                onClick={() => {
                  setPopup(undefined);
                  setDialog({ kind: "suggest", selection: popup.text, occurrence: popup.occurrence });
                }}
              >
                {t("popupSuggest")}
              </button>
            </div>
          )}
        </main>

        {!sideOpen && (
          <aside className="wr-side-rail">
            <button onClick={() => toggleSide(true)} title={t("showPanel")} aria-label={t("showPanel")}>«</button>
            <button onClick={() => toggleSide(true, "comments")} title={t("tabComments")}>
              <span className="wr-rail-label">{t("tabComments")}</span>
              {activeComments > 0 && <span className="wr-badge">{activeComments}</span>}
            </button>
            <button onClick={() => toggleSide(true, "revisions")} title={t("tabRevisions")}>
              <span className="wr-rail-label">{t("tabRevisions")}</span>
              {pendingRevisions.length > 0 && <span className="wr-badge wr-badge-rev">{pendingRevisions.length}</span>}
            </button>
          </aside>
        )}
        <aside className="wr-side" style={sideOpen ? undefined : { display: "none" }}>
          <div className="wr-tabs">
            <button className={tab === "comments" ? "active" : ""} onClick={() => setTab("comments")}>
              {t("tabComments")} {activeComments > 0 && <span className="wr-badge">{activeComments}</span>}
            </button>
            <button className={tab === "revisions" ? "active" : ""} onClick={() => setTab("revisions")}>
              {t("tabRevisions")} {pendingRevisions.length > 0 && <span className="wr-badge wr-badge-rev">{pendingRevisions.length}</span>}
            </button>
            <button className="wr-tabs-hide" onClick={() => toggleSide(false)} title={t("hidePanel")} aria-label={t("hidePanel")}>»</button>
          </div>
          {tab === "comments" ? (
            <CommentsPanel
              comments={comments}
              me={me}
              selectedId={selectedComment}
              draftQuote={draftQuote}
              onSelect={setSelectedComment}
              onCreate={createComment}
              onCancelDraft={() => setDraftQuote(undefined)}
              onReply={replyComment}
              onToggleResolve={toggleResolve}
              onDelete={deleteComment}
              orphanIds={orphanIds}
              syncErrors={syncErrors}
              boardEnabled={settings.workItems.enabled}
              workItemHref={workItemHref}
            />
          ) : (
            <RevisionsPanel
              revisions={revisions}
              settings={settings}
              me={me}
              selectedId={selectedRevision}
              onSelect={setSelectedRevision}
              onVote={vote}
              onApply={apply}
              onWithdraw={r => closeRevision(r, "withdrawn")}
              onCloseRejected={r => closeRevision(r, "rejected")}
              onReply={replyRevision}
              generated={generated}
              roles={roles}
              syncErrors={syncErrors}
              boardEnabled={settings.workItems.enabled}
              workItemHref={workItemHref}
            />
          )}
        </aside>
      </div>

      {dialog?.kind === "suggest" && page && (
        <SuggestDialog source={page.content} selection={dialog.selection} occurrence={dialog.occurrence} onSubmit={submitSuggestion} onClose={() => setDialog(undefined)} />
      )}
      {dialog?.kind === "roles" && isAdmin && page && roles && (
        <PageRolesDialog page={page.path} current={pageDoc} inherited={roles} onSave={saveRoles} onClose={() => setDialog(undefined)} />
      )}
      {dialog?.kind === "settings" && isAdmin && <SettingsDialog settings={settings} onSave={saveSettings} onClose={() => setDialog(undefined)} />}
    </div>
  );
}
