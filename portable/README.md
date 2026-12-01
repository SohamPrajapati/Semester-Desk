# Semester Desk with email codes

The email-code build runs as a Cloudflare Worker with its own D1 database. It uses Supabase to send and verify email codes. The site allows sign-in only for addresses in `INVITED_EMAILS`.

## Set up the accounts

- Create a Supabase project. Under Authentication, enable the Email provider and keep signups enabled so a listed address can sign in for the first time. In the **Magic Link** email template, include the one-time code using `{{ .Token }}` and remove the sign-in link if you want the message to show only the code.
- Configure custom SMTP in Supabase for invited recipients. Supabase’s built-in mail service is restricted to project team addresses by default. Keep the SMTP credentials in the Supabase dashboard.
- Create a D1 database in the Cloudflare account that will host the new worker. Authenticate Wrangler using its browser login. Use an account you control for both services.

## Build and deploy

Run `npm run build:email` from the repository root. Copy `portable/wrangler.example.jsonc` to `portable/wrangler.jsonc` and set the Supabase URL, initial email allowlist, and D1 database ID. Supply the Supabase publishable key as the runtime variable `SUPABASE_PUBLISHABLE_KEY` through Wrangler or the Cloudflare dashboard.

Use `portable/dist/schema.sql` once to initialize a fresh D1 database, then deploy the Worker using `portable/wrangler.jsonc`. Use HTTPS for sign-in. Test that an invited address can sign in and that another address cannot see the workspace.

## Move the existing workspace

Export complete rows from `records`, `completions`, and `section_shares` on the old site. If the export is paginated, collect every page and verify that no values were truncated. Take a final export before switching the link so changes made during setup are included.

After each existing owner has verified their email, map their old workspace ID to their authenticated Supabase user ID. Run `node portable/make-import.mjs snapshot.json owner-map.json private-import.sql` against the export and mapping stored outside the source tree. Apply the generated SQL once to the initialized destination database. The import preserves relationships and permissions while replacing the owner IDs. Keep the snapshot and import file private.

Verify record counts and check the calendar, project tasks, diary, and any existing shares under the new sign-in before retiring the old URL.

## Optional Google sign-in

Follow the [Supabase Google Auth setup](https://supabase.com/docs/guides/auth/social-login/auth-google) for your project. Download the Google “G” logo from the [Google sign-in branding guidance](https://developers.google.com/identity/branding-guidelines), save it as `portable/google-g.png`, and set `GOOGLE_SIGN_IN_ENABLED=1` in your local Worker configuration before building and deploying.
