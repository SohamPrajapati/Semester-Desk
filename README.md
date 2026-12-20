<div align="center">
  <img src="portable/favicon.svg" width="72" height="72" alt="Semester Desk icon">
  <h1>Semester Desk</h1>
  <p>A private, self-hostable planner for university and everyday life.</p>
  <p>
    <a href="https://semester-desk-demo.sdesk.workers.dev/" target="_blank" rel="noopener noreferrer"><strong>Try the interactive demo</strong></a>
    · <a href="https://github.com/SohamPrajapati/Semester-Desk/releases">Demo releases</a>
    · <a href="#feature-highlights">Features</a>
    · <a href="#self-host-semester-desk">Self-host</a>
    · <a href="#ideas-and-feedback">Share feedback</a>
  </p>
</div>

[![The Solstice theme showing a fictional student’s exam countdown, study schedule, habits and projects](docs/solstice.png)](https://semester-desk-demo.sdesk.workers.dev/)

## Feature highlights

| Try this | Where to find it |
| --- | --- |
| **Plan around exams** | **Today → Exams & tests** shows upcoming dates and counts down to each exam. In **Layout**, drag boards or tap a handle to choose a position. Switch boards on or off. |
| **Track your degree** | **Analytics** compares semesters, tracks a degree credit target, and shows the next seven days of work. Log minutes on a Calendar study block to compare actual and planned time. |
| **Create a semester of assignments** | Open a module and choose **Schedule weekly assignments**. Review dates, skip breaks and create the selected deadlines together. Brandenburg public holidays start unchecked. |
| **Get straight to writing** | **Library → Notes** opens the editor with compact formatting controls. Use **Aa** for text styles, choose a module or project under the title and open **History** to restore an earlier version. |
| **Make it yours** | **Account & settings → Appearance** offers light and dark palettes, including the illustrated Solstice theme. Pick an accent and preview it across the app. |
| **Run a command** | Press **Ctrl / ⌘ + K** and type **>** for actions. Try **> new note** or **> study analytics**. |
| **Discuss improvements** | **Account & settings → Feedback & ideas** lets signed-in members post suggestions and reply under nicknames. Admins can moderate and resolve threads. |

## Explore the demo

Browse a fictional student’s timetable, coursework, projects, and notes. Try checking off a habit, updating a project phase, or editing the Study Resources table. Changes stay in your browser. Select **Reset demo** to restore the sample workspace.

[Browse demo releases](https://github.com/SohamPrajapati/Semester-Desk/releases) to try past versions side by side or download a standalone HTML copy. Each hosted version keeps its sample edits separate.

[![Study analytics with semester credits, upcoming assessments, deadlines and logged study time](docs/analytics.png)](https://semester-desk-demo.sdesk.workers.dev/#desk=Analytics)

## Workspace guide

| Workspace | What it helps you do |
| --- | --- |
| **Today and Plan** | See what’s due, find your next class, schedule study blocks, and track habits. Use **Calendar tools → Check schedule** to find overlaps and busy days in the next four weeks. |
| **University** | Organize modules by semester, plan assignments and assessments, and track grades privately. Select **Laboratory** or **Seminar** as the module type for pass/fail results. A pass earns credits. Both outcomes stay out of GPA. Lab sessions inside graded modules leave grading unchanged. Preview a CSV or iCalendar import into existing modules, or try a target score in a module’s grade simulator. |
| **Projects** | Group tasks into phases, switch between board, table, and timeline views, and open linked notes and research tables from the project. |
| **Library** | Write notes, preview and restore up to 30 previous versions, keep a private diary, and organize resources in linked tables. |
| **Search** | Use the magnifier or Ctrl / ⌘ + K to find coursework, projects, tasks, tables and notes. Recent items appear newest first on this device. Search includes shared titles and sender names. Your diary stays private. |
| **Sharing** | See shared items alongside your own, pin shared notes, and review recent edits in Activity. Use Comments for a conversation between an owner and one recipient, including view-only recipients. Share semester, module, and project bundles with invited friends. Choose what to copy and how to handle matching items. The site admin gets an inbox alert when an invited account first signs in. |
| **Account & settings** | Install the app on supported devices or restore deleted work from the 30-day recycle bin. Diary entries and profile data bypass the bin. |
| **Offline and backup** | Read saved sections offline, edit supported items, and export a workspace backup. |

## Keyboard shortcuts

Press **?** outside an editor or open **Account & settings → Keyboard shortcuts**. Search by action or key, then select a row to record a shortcut or choose keys from menus. You can unassign individual actions, restore defaults or pause plain keys. Account preferences sync when you load your workspace. Demo preferences stay in your browser.

| Keys | Action |
| --- | --- |
| **Ctrl / ⌘ + K** | Search the workspace |
| **G** then **C** | Open Calendar |
| **N** then **T** | Create a task |
| **N** then **N** | Create a note |
| **J** / **K** | Previous / next period in Calendar or Habits, or adjacent entry in Notes or Diary |
| **E** / **Esc** | Start writing in an editable document or return to navigation |
| **Ctrl / ⌘ + Enter** | Save the item editor form |

Press **G**, **N** or **V** to see the available second keys. Plain keys pause in text fields. Your browser and operating system may reserve some combinations.

## Self-host Semester Desk

The app runs on Cloudflare Workers with D1 and uses Supabase Auth for invitation-only sign-in. You’ll need Node.js 24, npm, and Cloudflare and Supabase accounts.

```sh
npm ci
npm run build:email
node scripts/test-features.mjs
```

Follow the deployment guide to configure your Worker, initialize D1, and set up sign-in. [Deployment guide](portable/README.md)

For a local copy of the fictional demo, run `npm run build:demo` and serve `dist/demo` with a local HTTP server.

## Ideas and feedback

For ideas about your own installation, use **Account & settings → Feedback & ideas**. Discussions are visible to signed-in members on that site. The public demo stores sample discussions only in your browser.

Suggestions, questions, bug reports, and pull requests are welcome. Tell us what you were trying to do and how Semester Desk could make it easier. For a bug, include the page, browser, and steps to reproduce it. Use sample data in screenshots. [Open a GitHub issue](https://github.com/SohamPrajapati/Semester-Desk/issues/new)

## Release workflow

Create a local `.release.local.json` with your repository, branch, and Wrangler command. Keep your Worker settings in `portable/wrangler.jsonc`.

```json
{
  "repository": "https://github.com/YOUR_NAME/YOUR_REPOSITORY.git",
  "branch": "main",
  "wrangler": "wrangler"
}
```

Authenticate GitHub CLI and Wrangler, then choose a Semantic Versioning tag and run `npm run release -- --version v0.24.0 "Improve private diary recovery"`. This publishes the source and static demo to GitHub and deploys the app to Cloudflare. The source export excludes your local deployment configuration, database files, and credentials.

Use `vMAJOR.MINOR.PATCH` tags. While the app is in its initial `0.x` series, increment the minor number for a new feature and the patch number for a fix. Use a major version for a breaking change after `1.0.0`. Production releases use a plain version such as `v0.24.0`; mark a test release with a suffix such as `v0.24.0-beta.1`. Test releases are labeled as pre-releases and do not replace the latest production release. The release script marks the newest production version as **Latest**.

The release migration maps the existing `demo-001` through `demo-022` GitHub releases to `v0.1.0` through `v0.22.0`. Their older hosted demo URLs remain available. New releases use SemVer tags and keep the numbered demo URLs for compatibility.

- Add `--source-only` before the commit message to publish to GitHub without deploying.
- Set `"deployDemo": true` in your local release settings to refresh the separate demo Worker on each full release. Releases also regenerate `docs` for repositories using GitHub Pages.

- To publish versioned demos, set `"publishDemoReleases": true` with `"deployDemo": true` and an HTTPS `demoOrigin`. The first run backfills releases for commits that changed `docs/index.html` on the main branch. Later releases append new builds after both deployments succeed. Each release points to the source for that build and links to a standalone HTML download. Keep the published history intact to preserve release URLs.
- Optional `releaseNotes` entries in the same file can provide a `title` and `description` keyed by the SemVer tag (for example `v0.24.0`). Existing `demo-###` keys remain supported during migration. By default the commit subject is used.

### Admin tools

**Account & settings → Site access** shows an estimate of how many additional daily users the free hosting plan could support. It assumes 600 Worker requests, 50,000 rows read, 600 rows written per active day and 5 MB stored per person, with a 40% reserve. Treat it as a planning estimate. Check [Worker limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 quotas](https://developers.cloudflare.com/d1/platform/pricing/) and [database size limits](https://developers.cloudflare.com/d1/platform/limits/) against your actual usage.

With demo deployment enabled, set **demoOrigin** to the HTTPS origin of your demo Worker in the local release settings. **Site versions** then links to the current sample and up to two previous public demos, with separate browser storage for each. Only the admin sees the comparison panel. Previous versions contain fictional data. Use the Worker version ID to roll back code in Cloudflare after checking schema compatibility. A rollback leaves D1, GitHub and the sample site unchanged.

## Credits and license

Maintained by **Soham Prajapati** and built with AI assistance. Application code is available under the MIT license. [MIT License](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md)
