# Wiki Review – Comments & Revisions

Bring Word-style review to the Azure DevOps Wiki: comment on any piece of text and propose changes
that the team approves before they are applied to the page.

## Features

- **Inline comments** – select text in a wiki page and click *Comment*. The text stays highlighted;
  threads support replies and can be resolved / reopened.
- **Suggested changes (track changes)** – select text and click *Propose change*: reviewers see the
  original text struck through and the proposal underlined, directly in the page.
- **Approval workflow** – reviewers approve or reject. When the required number of approvals is reached
  the change is applied to the wiki (automatically or with one click), with a commit comment that names
  the author. A single rejection blocks the revision.
- **Conflict safety** – revisions are applied with optimistic concurrency: if the page changed meanwhile,
  the revision is marked *conflict* instead of overwriting someone else's work.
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

## Permissions

### Requested scopes

| Scope | Why |
|---|---|
| **Wiki (read & write)** – `vso.wiki_write` | List wikis, read pages and, when a revision is approved, write the change to the page. |
| **Code (read)** – `vso.code` | Wiki images are stored in the wiki's Git repository (`/.attachments`); without this scope images in pages would not load. The extension never writes code. |

Scopes are an upper bound, not extra rights: the extension always acts with the permissions of the signed-in
user. A user who cannot edit the wiki cannot edit it through this extension either.

### Who can do what

- **Everyone who can read the wiki** can comment and propose changes.
- **Applying a revision** writes the wiki page **as the user who applies it** (with auto-apply: the user who gives
  the deciding approval). That user needs *Contribute* permission on the wiki; without it the revision stays pending.
- **Settings** can only be changed by project or organization administrators; everyone else sees them read-only.
- Azure DevOps extension data storage has no per-document permissions, so approval rules are enforced by the
  extension UI. The authoritative protection is the wiki's own *Contribute* permission, enforced by Azure DevOps.
- Images in pages are read from the wiki repository; users without read access to it will not see them.

## Privacy

- **Your data stays in your Azure DevOps organization.** The extension only talks to the Azure DevOps REST APIs of
  the organization it is installed in. It has no backend, uses no external services and sends no telemetry.
- **What is stored:** comments, replies, proposed changes, votes and per-project settings, together with the
  author's Azure DevOps display name, user ID and timestamps. They are kept in the Azure DevOps
  *Extension Data Service* of your organization, separated per project.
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
