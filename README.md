<div align="center">
  <img src="portable/favicon.svg" width="72" height="72" alt="Semester Desk icon">
  <h1>Semester Desk</h1>
  <p>A private, self-hostable planner for university and everyday life.</p>
  <p>
    <a href="https://semester-desk-demo.sdesk.workers.dev/" target="_blank" rel="noopener noreferrer"><strong>Try the interactive demo</strong></a>
    · <a href="#self-host-semester-desk">Self-host</a>
    · <a href="#ideas-and-feedback">Share feedback</a>
  </p>
</div>

## Explore the demo

Browse a fictional student’s timetable, coursework, projects, and notes. Try checking off a habit, updating a project phase, or editing the Study Resources table. Changes stay in your browser. Select **Reset demo** to restore the sample workspace.

## What you can do

| Workspace | What it helps you do |
| --- | --- |
| **Today and Plan** | See what’s due, find your next class, schedule study blocks, and track habits. Use **Calendar tools → Check schedule** to find overlaps and busy days in the next four weeks. |
| **University** | Organize modules by semester, plan assignments and assessments, and track grades privately. Preview a CSV or iCalendar import into existing modules, or try a target score in a module’s grade simulator. |
| **Projects** | Group tasks into phases, switch between board, table, and timeline views, and open linked notes and research tables from the project. |
| **Library** | Write notes, preview and restore up to 30 previous versions, keep a private diary, and organize resources in linked tables. |
| **Search** | Use the magnifier or Ctrl / ⌘ + K to find coursework, projects, tasks, tables and notes. Search includes shared titles and sender names. Your diary stays private. |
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
```

Follow the deployment guide to configure your Worker, initialize D1, and set up sign-in. [Deployment guide](portable/README.md)

For a local copy of the fictional demo, run `npm run build:demo` and serve `dist/demo` with a local HTTP server.

## Ideas and feedback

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

Authenticate GitHub CLI and Wrangler, then run `npm run release -- "Describe the update"`. This publishes the source and static demo to GitHub and deploys the app to Cloudflare. The source export excludes your local deployment configuration, database files, and credentials.

- Add `--source-only` before the commit message to publish to GitHub without deploying.
- Set `"deployDemo": true` in your local release settings to refresh the separate demo Worker on each full release. Releases also regenerate `docs` for repositories using GitHub Pages.

## Credits and license

Maintained by **Soham Prajapati** and built with AI assistance. Application code is available under the MIT license. [MIT License](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md)
