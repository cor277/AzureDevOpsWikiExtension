import * as SDK from "azure-devops-extension-sdk";

/**
 * UI strings. English is the default; Italian is used when the user's Azure DevOps
 * culture (Profile → Language) is Italian. To add a language, add a dictionary with the same keys.
 */
const en = {
  appTitle: "Wiki Review",
  projectNotFound: "Project not found",
  loading: "Loading…",
  wiki: "Wiki",
  showChanges: "Show proposed changes",
  refresh: "Refresh",
  settings: "Settings",
  versionTitle: "Extension version",
  requiredApprovalsReadonly: "Required approvals: {n}",
  selfApprovalAllowed: " · self-approval allowed",
  settingsAdminOnly: "Approval rules are configured by project administrators",
  close: "Close",
  filterPages: "Filter pages…",
  pendingRevisionsBadge: "Pending revisions",
  activeCommentsBadge: "Active comments",
  noPages: "This wiki has no pages.",
  popupComment: "💬 Comment",
  popupSuggest: "✏️ Propose change",
  tabComments: "Comments",
  tabRevisions: "Revisions",
  revisionSubmitted: "Revision submitted for approval.",
  revisionApplied: "Revision \"{title}\" applied to the page.",
  cannotApply: "The revision could not be applied.",

  // comments
  commentsFilter: "Comment filter",
  filterActive: "Active",
  filterResolved: "Resolved",
  filterAll: "All",
  commentPlaceholder: "Write a comment… (Ctrl+Enter to send)",
  comment: "Comment",
  cancel: "Cancel",
  noCommentsActive: "No active comments.",
  noCommentsResolved: "No resolved comments.",
  noComments: "No comments.",
  selectTextToComment: "Select text in the page to comment on it.",
  wholePageComment: "Comment on the whole page",
  resolved: "Resolved",
  resolve: "Resolve",
  reopen: "Reopen",
  delete: "Delete",
  resolvedBy: "Resolved by {name} · {when}",
  reply: "Reply",
  replyPlaceholder: "Reply…",

  // revisions
  revisionsFilter: "Revision filter",
  filterPending: "In review",
  filterClosed: "Closed",
  noRevisionsPending: "No pending revisions.",
  noRevisionsClosed: "No closed revisions.",
  noRevisions: "No revisions.",
  revisionsHint: "Select text in the page and choose \"Propose change\".",
  statusPending: "In review",
  statusApplied: "Applied",
  statusRejected: "Rejected",
  statusWithdrawn: "Withdrawn",
  statusConflict: "Conflict",
  typePage: "page edit",
  typeText: "text edit",
  showDiff: "Show differences",
  approvals: "Approvals: {count}/{needed}",
  votedApproved: "approved",
  votedRejected: "rejected",
  approve: "Approve",
  approvedMine: "Approved ✓",
  reject: "Reject",
  rejectedMine: "Rejected ✕",
  applyToPage: "Apply to page",
  withdraw: "Withdraw",
  closeRejected: "Close as rejected",
  appliedBy: "Applied by {name} · {when}",
  closedBy: "{status} by {name} · {when}",
  commentRevision: "Comment on this revision…",

  // suggest dialog
  suggestTitle: "Propose change",
  submitForApproval: "Submit for approval",
  originalText: "Original text (markdown)",
  textNotFound:
    "The text was not found in the markdown source (formatting may differ from what is displayed). Fix the original text by copying it from the source below.",
  occurrenceInfo: "The text appears {count} times. Occurrence {n} of {count} will be changed:",
  prevOccurrence: "Previous occurrence",
  nextOccurrence: "Next occurrence",
  showSource: "Show the page's markdown source",
  proposedText: "Proposed text",
  previewChanges: "Preview of changes",
  titleOptional: "Title (optional)",
  reasonOptional: "Reason (optional)",
  defaultTitleDelete: "Delete \"{text}\"",
  defaultTitleEdit: "Edit \"{text}\"",

  // page editor
  unchangedLines: "… {n} unchanged lines …",

  // settings
  settingsTitle: "Review settings (project)",
  save: "Save",
  requiredApprovals: "Required approvals",
  allowSelfApproval: "Authors can approve their own revisions",
  autoApply: "Apply to the page automatically once the required approvals are reached",
  rejectionBlocks: "A single rejection blocks the revision until it is withdrawn.",

  // revision logic
  errOriginalMissing: "The original text is no longer in the page (someone else changed it).",
  errOriginalAmbiguous: "The original text appears several times in the page and the exact spot can no longer be identified.",
  errPageChanged: "The page changed after this revision was created. Create a new revision from the current version.",
  errPageChangedWhileApplying: "The page changed while the revision was being applied. Try again.",
  commitMessage: "Wiki Review: {title} (proposed by {author})",

  // time
  justNow: "just now",
  minutesAgo: "{n} min ago",
  hoursAgo: "{n} h ago",
  daysAgo: "{n} d ago"
};

export type StringKey = keyof typeof en;

const it: Record<StringKey, string> = {
  appTitle: "Wiki Review",
  projectNotFound: "Progetto non trovato",
  loading: "Caricamento…",
  wiki: "Wiki",
  showChanges: "Mostra modifiche proposte",
  refresh: "Aggiorna",
  settings: "Impostazioni",
  versionTitle: "Versione estensione",
  requiredApprovalsReadonly: "Approvazioni richieste: {n}",
  selfApprovalAllowed: " · auto-approvazione consentita",
  settingsAdminOnly: "Le regole di approvazione sono configurate dagli amministratori del progetto",
  close: "Chiudi",
  filterPages: "Filtra pagine…",
  pendingRevisionsBadge: "Revisioni in attesa",
  activeCommentsBadge: "Commenti attivi",
  noPages: "Nessuna pagina in questa wiki.",
  popupComment: "💬 Commenta",
  popupSuggest: "✏️ Proponi modifica",
  tabComments: "Commenti",
  tabRevisions: "Revisioni",
  revisionSubmitted: "Revisione inviata per approvazione.",
  revisionApplied: "Revisione \"{title}\" applicata alla pagina.",
  cannotApply: "Impossibile applicare la revisione.",

  commentsFilter: "Filtro commenti",
  filterActive: "Attivi",
  filterResolved: "Risolti",
  filterAll: "Tutti",
  commentPlaceholder: "Scrivi un commento… (Ctrl+Invio per inviare)",
  comment: "Commenta",
  cancel: "Annulla",
  noCommentsActive: "Nessun commento attivo.",
  noCommentsResolved: "Nessun commento risolto.",
  noComments: "Nessun commento.",
  selectTextToComment: "Seleziona del testo nella pagina per commentarlo.",
  wholePageComment: "Commento sull'intera pagina",
  resolved: "Risolto",
  resolve: "Risolvi",
  reopen: "Riapri",
  delete: "Elimina",
  resolvedBy: "Risolto da {name} · {when}",
  reply: "Rispondi",
  replyPlaceholder: "Rispondi…",

  revisionsFilter: "Filtro revisioni",
  filterPending: "In revisione",
  filterClosed: "Chiuse",
  noRevisionsPending: "Nessuna revisione in attesa.",
  noRevisionsClosed: "Nessuna revisione chiusa.",
  noRevisions: "Nessuna revisione.",
  revisionsHint: "Seleziona del testo nella pagina e scegli \"Proponi modifica\".",
  statusPending: "In revisione",
  statusApplied: "Applicata",
  statusRejected: "Rifiutata",
  statusWithdrawn: "Ritirata",
  statusConflict: "In conflitto",
  typePage: "modifica pagina",
  typeText: "modifica testo",
  showDiff: "Mostra differenze",
  approvals: "Approvazioni: {count}/{needed}",
  votedApproved: "approvato",
  votedRejected: "rifiutato",
  approve: "Approva",
  approvedMine: "Approvata ✓",
  reject: "Rifiuta",
  rejectedMine: "Rifiutata ✕",
  applyToPage: "Applica alla pagina",
  withdraw: "Ritira",
  closeRejected: "Chiudi come rifiutata",
  appliedBy: "Applicata da {name} · {when}",
  closedBy: "{status} da {name} · {when}",
  commentRevision: "Commenta la revisione…",

  suggestTitle: "Proponi modifica",
  submitForApproval: "Invia per approvazione",
  originalText: "Testo originale (markdown)",
  textNotFound:
    "Il testo non è stato trovato nel sorgente markdown (la formattazione può differire da quanto visualizzato). Correggi il testo originale copiandolo dal sorgente qui sotto.",
  occurrenceInfo: "Il testo compare {count} volte. Verrà modificata l'occorrenza {n} di {count}:",
  prevOccurrence: "Occorrenza precedente",
  nextOccurrence: "Occorrenza successiva",
  showSource: "Mostra sorgente markdown della pagina",
  proposedText: "Testo proposto",
  previewChanges: "Anteprima modifiche",
  titleOptional: "Titolo (facoltativo)",
  reasonOptional: "Motivazione (facoltativa)",
  defaultTitleDelete: "Elimina \"{text}\"",
  defaultTitleEdit: "Modifica \"{text}\"",

  unchangedLines: "… {n} righe invariate …",

  settingsTitle: "Impostazioni revisione (progetto)",
  save: "Salva",
  requiredApprovals: "Approvazioni richieste",
  allowSelfApproval: "L'autore può approvare la propria revisione",
  autoApply: "Applica automaticamente alla pagina al raggiungimento delle approvazioni",
  rejectionBlocks: "Un singolo rifiuto blocca l'applicazione finché non viene ritirato.",

  errOriginalMissing: "Il testo originale non è più presente nella pagina (modificato da qualcun altro).",
  errOriginalAmbiguous: "Il testo originale compare più volte nella pagina e il punto esatto non è più riconoscibile.",
  errPageChanged: "La pagina è stata modificata dopo la creazione della revisione. Crea una nuova revisione partendo dalla versione attuale.",
  errPageChangedWhileApplying: "La pagina è cambiata durante l'applicazione. Riprova.",
  commitMessage: "Wiki Review: {title} (proposta da {author})",

  justNow: "adesso",
  minutesAgo: "{n} min fa",
  hoursAgo: "{n} h fa",
  daysAgo: "{n} g fa"
};

const dictionaries: Record<string, Record<StringKey, string>> = { en, it };

let current: Record<StringKey, string> | undefined;

function detectLanguage(): string {
  let culture = "";
  try {
    culture = SDK.getPageContext().globalization.culture || "";
  } catch {
    /* SDK not initialized (tests) */
  }
  if (!culture && typeof navigator !== "undefined") culture = navigator.language || "";
  return culture.toLowerCase().split("-")[0];
}

/** Returns the translated string, replacing {placeholders} with params. */
export function t(key: StringKey, params?: Record<string, string | number>): string {
  if (!current) current = dictionaries[detectLanguage()] || en;
  let s = current[key] || en[key] || key;
  if (params) for (const p of Object.keys(params)) s = s.split(`{${p}}`).join(String(params[p]));
  return s;
}
