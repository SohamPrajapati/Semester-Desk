# Self-host Semester Desk

Deploy a private instance on Cloudflare Workers with a D1 database and Supabase Auth. Allowlisted addresses can sign in to their own workspaces.

## 1. Set up Supabase Auth

1. Create a Supabase project. In **Authentication**, enable the Email provider and keep signups enabled so invited users can sign in for the first time.
2. In **URL Configuration**, set **Site URL** to your Worker’s HTTPS address. Add the Google callback `https://YOUR_WORKER.workers.dev/auth/google/callback` to **Redirect URLs** if you enable Google sign-in.
3. Configure custom SMTP to send sign-in emails to invited users. Enter the SMTP credentials in the Supabase dashboard. The built-in sender is limited to your Supabase project team.

The app sends sign-in links by default. Keep the magic link in the email template.

## 2. Configure Cloudflare Workers and D1

Install Node.js 24 and run these commands from the repository root. Choose a database name you control.

```sh
npm ci
npx wrangler login
npx wrangler d1 create semester-desk
cp portable/wrangler.example.jsonc portable/wrangler.jsonc
```

In `portable/wrangler.jsonc`, enter the database name and ID under `d1_databases`. Set the Worker name and the variables below.

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Your Supabase project URL. |
| `SUPABASE_PUBLISHABLE_KEY` | Your Supabase publishable key. |
| `INVITED_EMAILS` | A comma-separated list of addresses allowed to sign in. |
| `INVITE_ADMIN_ID` | The admin’s verified Supabase user ID. Find it in **Authentication → Users** after the account exists. |
| `PUSH_*` | Optional browser reminder settings. Omit the example values until configured. |

Keep `portable/wrangler.jsonc` local. It is ignored by Git.

## 3. Build, initialize, and deploy

For a **new** database, run the schema once, then deploy.

```sh
npm run build:email
npx wrangler d1 execute DB --remote --config portable/wrangler.jsonc --file portable/dist/schema.sql
npx wrangler deploy --config portable/wrangler.jsonc
```

For an **existing** database, apply only the migrations it’s missing, in order, before deploying. Test sign-in with an invited address and confirm an uninvited address is denied.

Run the new drizzle/0017_feedback.sql migration before deploying the community board. This creates a separate discussion table and two indexes. Member posts and replies are visible to signed-in users of this installation. They are separate from personal backups. Deleting a topic removes all its replies.

Run drizzle/0018_completion_order.sql before deploying the current release. It adds completion timestamps so the All tasks list can put the most recently checked task first among completed tasks.

For an older deployment, apply drizzle/0015_workspace_history.sql and drizzle/0016_student_tools.sql first. Migration 0016 creates the recycle bin and per-share comments. Restored items remain private. Revoking a share deletes its thread. Migration 0015 creates the note version and sharing activity tables and triggers. Version history starts with the next saved edit. It keeps up to 30 earlier title and content pairs per note, accessible to the owner. Deleted notes and their versions can be recovered for 30 days. The activity feed displays recent edits to currently shared items. Revoking a share removes its events. These histories are separate from workspace snapshot exports.

The admin inbox uses `portable/migrations/0017_account_signup_notifications.sql` to record the first successful sign-in per invited account.

## Optional Google sign-in

Follow Supabase’s Google provider setup. Place the Google **G** logo in `portable/google-g.png`, set `GOOGLE_SIGN_IN_ENABLED=1` in the local Worker configuration, and rebuild and deploy. [Supabase Google setup](https://supabase.com/docs/guides/auth/social-login/auth-google) · [Google sign-in branding](https://developers.google.com/identity/branding-guidelines)

## Move an existing workspace

1. Export every row from `records`, `completions`, and `section_shares` on the old site. If the export is paginated, collect every page and check for truncated values.
2. After each owner has verified their email on the destination, map the old workspace IDs to their Supabase user IDs.
3. Run `node portable/make-import.mjs snapshot.json owner-map.json private-import.sql` and apply the generated SQL once to the initialized database. Keep all three files outside the repository.
4. Verify record counts, deadlines, project tasks, diary entries, and any shares before switching to the new URL.

For ideas, bug reports, and contribution links, see the main README. [Semester Desk README](../README.md#ideas-and-feedback)
