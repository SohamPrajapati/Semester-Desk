# Semester Desk

A self-hostable university planner with semesters, coursework, assessments, projects, notes, and private diary entries. Built with AI assistance and maintained by **Soham Prajapati**.

**[Try the interactive demo](https://semester-desk-demo.sdesk.workers.dev/)**. Explore a fictional student’s workspace, add a task, or edit a note. Demo changes are stored in your browser. Use **Reset demo** to restore the sample workspace.

- Keep deadlines, classes, study sessions, and projects in one workspace.
- Share complete modules or projects with invited friends.
- Find received shares by sender or type and copy missing items into your workspace.
- Use offline notes and tasks, calendar subscriptions, and browser reminders.

## Run your own instance

Use Node.js 24 and npm. The portable build runs on Cloudflare Workers with D1 and uses Supabase Auth for invitation-only sign-in.

```sh
npm ci
npm run build:email
```

The build produces `portable/dist/index.mjs` and `portable/dist/schema.sql`. [The deployment guide](portable/README.md) explains how to set up your own database, authentication, and Worker.

## Publish and deploy together

To publish future releases from a working copy, create a local `.release.local.json` with the destination GitHub repository and any Wrangler options needed by your environment. Keep your Worker configuration in `portable/wrangler.jsonc`.

```json
{
  "repository": "https://github.com/YOUR_NAME/YOUR_REPOSITORY.git",
  "branch": "main",
  "wrangler": "wrangler"
}
```

Authenticate GitHub CLI and Wrangler locally, then run:

```sh
npm run release -- "Describe the update"
```

The release builds the app, publishes the source and the static demo to GitHub, then deploys that working copy to Cloudflare. Add `--source-only` before the commit message to publish to GitHub without deploying the app. The export excludes local deployment configuration, database files, and hosting identifiers.

Run `npm run build:demo` to build the standalone demo in `dist/demo`. Releases also regenerate it in `docs` for repositories using GitHub Pages. Set `"deployDemo": true` in your local release settings to deploy the demo to a separate, static Cloudflare Worker on each full release.

## License

The application code is available under the [MIT License](LICENSE), with a copyright notice for Soham Prajapati. [Third-party notices](THIRD-PARTY-NOTICES.md) cover bundled icons and fonts.
