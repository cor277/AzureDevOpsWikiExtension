# Wiki Review – Comments & Revisions

Bring Word-style review to the Azure DevOps Wiki: comment on any piece of text and propose changes
that the team approves before they are applied to the page.

## Features

- **Inline comments** – select text in a wiki page and click *Comment*. The text stays highlighted;
  threads support replies and can be resolved / reopened.
- **Suggested changes (track changes)** – select text and click *Propose change*: reviewers see the
  original text struck through and the proposal underlined, directly in the page.
- **Page roles** – every page has an *owner* (approves revisions), an optional *reviewer* assigned by
  administrators, and a configurable list of *approvers* with the number of approvals needed.
- **Approval workflow** – approvers approve or reject. When the required number of approvals is reached
  the change is applied to the wiki (automatically or with one click), with a commit comment that names
  the author. A single rejection blocks the revision.
- **Conflict safety** – revisions are applied with optimistic concurrency: if the page changed meanwhile,
  the revision is marked *conflict* instead of overwriting someone else's work.
- **Board integration (optional)** – every comment and revision becomes a Task under a per-page work item
  ("Work on wiki page: …"), assigned to the page owner. Messages are copied to the work item with @mentions, so
  Azure DevOps sends the e-mail notifications; resolving, approving, rejecting or withdrawing closes the Task.
- **Generated pages** – for pages produced by a script, approved revisions are never written to the wiki: they
  become *Accepted* until the change is carried into the source model.
- **Direct links** – `…/_apps/hub/<publisher>.<extension>.wiki-review-hub?path=/Some/Page&thread=<id>` opens a page
  and a comment or revision.
- **Lost anchors** – when the commented text is no longer in the page, the comment is flagged
  *Text no longer in the page* and keeps showing the original quote.
- **Azure Wiki markdown** – images with size (`![alt](/.attachments/x.svg =560x)`) and attachments stored in
  the wiki repository are shown (and opened on click) with the user's credentials.
- **Page tree** – the page list folds like the wiki's own: the ▸ arrow expands or collapses a page's sub-pages
  (remembered per wiki); the open page's parents are always expanded. A collapsed page shows the badges of its
  hidden sub-pages too (dashed outline): reviewer R (red when late), pending revisions, active comments.
- **Resizable page list** – drag its border; the width is remembered (double-click to reset). With a filter, the
  list shows the page name with its parent path below.
- **Hideable side panel** – the » button folds comments and revisions into a thin bar (with counters) to give the
  page the full width; it reopens from that bar, or by itself when you click a highlight or start a comment.
- **Per-page badges** – the page list shows how many active comments and pending revisions each page has.
- **English and Italian UI** – the language follows each user's Azure DevOps profile
  (*User settings → Time and Locale → Language*): Italian profiles get the Italian UI, everyone else English.
- Project wikis and code (published) wikis.

## Where to find it

**Overview → Wiki Review** (next to Summary, Dashboards and Wiki) in every project where the extension is installed.

## How to use

1. Open **Overview → Wiki Review** and pick a page.
2. Select some text:
   - **💬 Comment** starts a comment thread anchored to that text;
   - **✏️ Propose change** opens an editor with the selected text: write the replacement and submit it for approval.
     If the same text appears more than once, the dialog shows which occurrence will be changed.
3. Reviewers open the **Revisions** tab, approve or reject. Once approved, the change is written to the wiki page.

## Settings (per project)

| Setting | Default |
|---|---|
| Required approvals | 1 |
| Author can approve own revision | No |
| Apply automatically once approved | Yes |
| Page roles (owner, reviewer, approvers) | owner = author of the page's last change, sole approver |
| Generated pages (path prefixes) | none |
| Board integration | Off |

### Page roles

| Role | Who | What |
|---|---|---|
| **Owner** | page setting, else rule, else default owner, else the author of the page's last change | Approves revisions (by default the only approver, own revisions included) |
| **Reviewer** | page setting or rule (optional), with an optional due date | Gets the page work item; clicks *Complete review* when done |
| **Approvers** | page setting, else rule, else the owner; plus the number of approvals required | Only approvers can approve or reject; one rejection blocks the revision |

- Rules (*Settings → Page roles*), one per line, the most specific path prefix wins field by field:
  `/Privacy Data Book => owner=a@example.com; reviewer=b@example.com; approvers=a@example.com, c@example.com; required=2`
- Page overrides (*Page roles* button on the page) and reviewer assignment are for project administrators only.
- Approvers other than the owner cannot approve their own revisions unless *Authors can approve their own
  revisions* is on.
- The page list marks pages with a reviewer (**R**, red when overdue, ✓ when the review is complete).

### Board integration

When enabled (*Settings → Board integration*):

- The first comment or revision on a page creates a parent work item *Work on wiki page: &lt;page&gt;*. The type is
  automatic (Product Backlog Item, User Story, Requirement or Issue, depending on the process) or configurable.
- Each comment / revision creates a child *Task* titled *Comment #n · &lt;page&gt;* or *Revision #n · &lt;page&gt;*.
- The parent work item belongs to the page's **reviewer** (or the owner, when there is no reviewer); it is created
  as soon as a reviewer is assigned, who is @mentioned with the due date.
- **Tasks**: comments and revisions of the reviewer go to the **owner**; those of anybody else (owner,
  administrators, stakeholders) go to the **reviewer**; without a reviewer, everything goes to the owner. When the
  roles change, open Tasks are reassigned.
- Area path and iteration: configurable; by default the team's default area and the sprint containing today
  (between sprints: the next one to start, so open work never lands in a finished sprint).
  *Only sprints whose path contains* restricts the choice (e.g. `Sprint`) when the team also follows other
  iterations. The reviewer's due date is written to the parent's *Target Date*.
- Every message in the hub is copied as a work item comment mentioning its author and the owner. Optionally,
  comments written directly on the work item are imported into the thread.
- Resolving a comment, or approving / rejecting / withdrawing a revision, closes the Task with a note; reopening a
  comment reopens it. The parent closes when all its Tasks are closed (and, with a reviewer, the review is
  complete) and reopens when a new one arrives.
- **Confidentiality:** titles and fields of work items contain only the page, the type and the number (plus a
  link and a quote of the page text truncated to 80 characters). The text of comments is only copied into work
  item comments.
- Every work item created by the extension is tagged `wiki review`. If a work item is deleted on the board, it is
  created again (for items still open) the next time the page is opened.
- If a work item cannot be created (permissions, missing type…), the comment is saved anyway, a ⚠ marks it and the
  sync is retried the next time the page is opened.

### Data fields for external tools

Comments and revisions live in the extension data collections `comments-<projectId>` and `revisions-<projectId>`;
per-page data in `pages-<projectId>`. Fields added by the board integration: `workItemId`, `pbiId`, `number`,
`wiCommentId`, `wiSyncedStatus`, `wiAssignee`, `replies[].wiCommentId` (and the page document's `pbiId`, `seq`,
`wiAssignee`, `wiReviewerNotified`). Page roles set on a page live in its page document: `owner`, `reviewer`,
`reviewDue`, `approvers`, `requiredApprovals`, `reviewDone`. `author.login` / `votes[].user.login` hold the account name. Revision status
`accepted` (with `acceptedBy` / `acceptedAt`) marks an approved change on a generated page; an external tool sets
`status: "applied"` and `recepita: <ISO date>` once it is incorporated. Unknown fields are preserved on update.
Work item comments containing `[Wiki Review]` are never imported into threads.

## Permissions

### Requested scopes

| Scope | Why |
|---|---|
| **Wiki (read & write)** – `vso.wiki_write` | List wikis, read pages and, when a revision is approved, write the change to the page. |
| **Code (read)** – `vso.code` | Wiki images are stored in the wiki's Git repository (`/.attachments`); without this scope images in pages would not load. Also used to find the last author of a page (board integration). The extension never writes code. |
| **Work items (read & write)** – `vso.work_write` | Board integration: create, update, comment on, close and reopen the work items of comments and revisions; read team area and current sprint. Not used while the board integration is off. |

Scopes are an upper bound, not extra rights: the extension always acts with the permissions of the signed-in
user. A user who cannot edit the wiki cannot edit it through this extension either.

### Who can do what

- **Everyone who can read the wiki** can comment and propose changes.
- **Applying a revision** writes the wiki page **as the user who applies it** (with auto-apply: the user who gives
  the deciding approval). That user needs *Contribute* permission on the wiki; without it the revision stays pending.
- **Settings** can only be changed by project or organization administrators; everyone else sees them read-only.
- Azure DevOps extension data storage has no per-document permissions, so approval rules are enforced by the
  extension UI. The authoritative protection is the wiki's own *Contribute* permission, enforced by Azure DevOps.
  The same applies to page roles (who may assign reviewers, who may approve).
- Images in pages are read from the wiki repository; users without read access to it will not see them.

## Privacy

- **Your data stays in your Azure DevOps organization.** The extension only talks to the Azure DevOps REST APIs of
  the organization it is installed in. It has no backend, uses no external services and sends no telemetry.
- **What is stored:** comments, replies, proposed changes, votes and per-project settings, together with the
  author's Azure DevOps display name, user ID and timestamps. They are kept in the Azure DevOps
  *Extension Data Service* of your organization, separated per project.
- **Board integration (off by default):** when an administrator enables it, comments and replies are copied as
  comments of work items in the same project, visible to everyone who can see the board. Work item titles and
  fields contain only the page, the type and the number, a link and a quote of the page text truncated to
  80 characters.
- **What is not stored:** wiki content is never copied anywhere except the proposed text of a revision.
  No cookies, tracking or analytics.
- **Deletion:** authors can delete their own comments. All extension data is managed by Azure DevOps and may be
  removed when the extension is uninstalled from the organization.
- Fonts, icons and libraries are bundled in the extension package; nothing is loaded from third-party CDNs.

## Development

```bash
npm install
npm run build          # webpack -> dist/
npm run package        # creates out/*.vsix (bumps patch version)
npm run publish        # publishes to the Marketplace (needs a PAT: tfx login or --token)
npm run package:dev    # private DEV variant (different extension id)
```

## Disclaimer

**Use this extension at your own risk.** It is provided "as is", without warranty of any kind, express or
implied. The authors and contributors are not liable for any damage, loss of data (including wiki content,
comments or revisions), service disruption, or any other issue arising from installing or using it.

In particular:

- Approving a revision **writes to your wiki**. Review changes carefully before applying them; use the wiki
  history (Git) to restore previous versions if needed.
- Comments and revisions live in the Azure DevOps extension data storage, not in the wiki. They may be lost
  if the extension is uninstalled or the storage is cleared, and they are not backed up by this extension.
- This is a community project, not affiliated with or endorsed by Microsoft.

See [LICENSE](LICENSE) for the full terms.

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/cor277/AzureDevOpsWikiExtension).

## License

[MIT](LICENSE)
