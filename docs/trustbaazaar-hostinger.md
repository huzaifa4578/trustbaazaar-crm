# TrustBaazaar CRM on Hostinger

This is a private team deployment of [ArnasDon/wacrm](https://github.com/ArnasDon/wacrm)
based on `183b310aa964088da1bd8acd35d97536b38ba76f`. Keep the [MIT license](../LICENSE).

## Deploy the web app

Use the existing Premium plan in hPanel. Choose Websites → Add website → Node.js Web App
and import [the GitHub fork](https://github.com/huzaifa4578/trustbaazaar-crm).
Use a new web app for `crm.trustbaazaar.in`. Leave the WordPress site, its document
root, payments, DNS and nameservers unchanged. Stop if hPanel requires a purchase or DNS changes.

| Setting | Value |
| --- | --- |
| Branch and root | `main` and repository root `.` (the local folder is called `app`) |
| Framework | Next.js, server rendering |
| Runtime | Node.js 22.x, at least 22.12.0, latest patched release |
| Package manager | npm, use `npm ci` if the install command is editable |
| Build | `npm run build` |
| Output | Next.js preset, `.next` if requested |
| Start | Next.js preset, `npm start` if requested. Keep the host-assigned port. |

Use [Hostinger's Node.js deployment guide](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/)
and [upstream setup](https://wacrm.tech/docs/deployment-hostinger). The existing
Next.js config includes the [Turbopack worker setting](https://www.hostinger.com/support/how-to-fix-next-js-16-turbopack-build-errors-on-hostinger/).
Use Git import. Keep local config, build directories and credential backups off the upload.

## Web App environment

Set these in the new Web App environment panel before building. Rebuild after changes.
Only the three public connection and site values and optional locale belong in browser code.

| Variable | Value or source |
| --- | --- |
| NEXT_PUBLIC_SITE_URL | `https://crm.trustbaazaar.in` without a trailing slash |
| NEXT_PUBLIC_SUPABASE_URL | Dedicated Mumbai project URL, as configured locally |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | Dedicated publishable key under the upstream variable name |
| SUPABASE_SERVICE_ROLE_KEY | Dedicated server secret or legacy service-role key |
| ENCRYPTION_KEY | Original 64-hex-character local key. Preserve a secure backup before storing tokens. |
| META_APP_SECRET | Meta app settings → Basic. Keep unset until issued. Inbound verification then stays closed. |
| WHATSAPP_WEBHOOK_VERIFY_TOKEN | Optional server-only setup token for the GET challenge before a sender exists. Use 32 random bytes in lowercase hex. |
| AUTOMATION_CRON_SECRET | Separate random scheduler secret from the local configuration |
| NEXT_PUBLIC_APP_LOCALE | Optional, `en` |
| ALLOWED_INVITE_HOSTS | Optional, `crm.trustbaazaar.in` |
| META_APP_ID | Required for image-header template uploads |
| META_API_VERSION | Set the supported Graph version selected for the Meta app |

Leave template dry runs off. Keep owner and team passwords, management tokens,
the WhatsApp user token and webhook verify token out of hosting variables.

## Supabase and identity

Use only the dedicated project. Its schema is already installed through 070 plus two
CRM migrations. Hosted history groups some files together. Do not replay or reset it.
For an entirely new empty project use the fork's SQL files in ascending filename order.
The three storage buckets stay private. The database denies self-registration and
accepts admin provisioning or Supabase invitations. Also turn off **Allow new users to sign up**
in Auth → Providers. Keep email/password login enabled.

Set the Site URL to `https://crm.trustbaazaar.in`. In Auth → URL Configuration
allow the following exact URLs. Remove local callbacks after development.

```text
https://crm.trustbaazaar.in/auth/callback
https://crm.trustbaazaar.in/auth/callback?next=/dashboard
https://crm.trustbaazaar.in/auth/callback?next=/reset-password
https://crm.trustbaazaar.in/auth/callback?next=%2Freset-password
http://localhost:3000/auth/callback
http://localhost:3000/auth/callback?next=/dashboard
http://localhost:3000/auth/callback?next=/reset-password
http://localhost:3000/auth/callback?next=%2Freset-password
```

For initial setup only, use the ignored local `.env.local`. Confirm you control both
addresses first. Set `CRM_OWNER_EMAIL` and `CRM_OWNER_PASSWORD`. Optionally set
`CRM_TEAM_EMAIL` and `CRM_TEAM_PASSWORD` for an approved second identity.
Use two distinct passwords of at least 16 characters. The helper directly confirms
these accounts without sending mail. It never resets existing passwords.

```sh
node --env-file=.env.local scripts/provision-team.mjs
```

The helper verifies password logins and adds the second identity as a viewer via
the existing invitation RPC. Save the passwords in a password manager and remove
the temporary four local fields. Restart the app. To add another user, provision their
Supabase identity first, then use the CRM Members invitation. Existing users sign
in and accept the invitation. Promote a viewer to agent only when messaging is authorized.

## WhatsApp and verification

For verification before linking a sender, set the same setup token in the Web App
environment and Meta's Verify token field. Rebuild and restart the Web App.
In **Settings → WhatsApp → API Credentials → Webhook Verify Token**, paste the
same token on first save. Once any sender exists, only encrypted account tokens
are accepted. Remove the setup variable from local and host environments after
saving, then restart so it cannot reactivate if the configuration is reset.
The saved field is masked. Keep a secure copy. A successful GET does not enable
incoming messages or bypass the app-secret signature requirement.

1. In [Meta Apps](https://developers.facebook.com/apps/) choose a business app with the
   WhatsApp use case and the owner's portfolio and WABA. Choose the test sender
   and verify a permitted test recipient. Check expiry, sender assets and permissions.
2. Add the app secret in host settings. In CRM Settings → WhatsApp save phone number
   ID, WABA ID, access token and a separate random verify token. Leave the test PIN empty.
3. Once HTTPS is verified, use `https://crm.trustbaazaar.in/api/whatsapp/webhook`
   with the matching verify token. Confirm the WABA app subscription and subscribe to
   `messages`, `message_template_status_update`, `message_template_quality_update`
   and `message_template_components_update`. Keep authorization headers, verification
   query strings and webhook bodies out of logs.
4. Check invalid signature rejection, then have the authorized test recipient message
   the test sender. Verify a single inbox message after a retry, a manual reply within
   24 hours and actual delivery/read receipts where available. No broadcasts or customer lists.
5. For production, verify a dedicated number via SMS or call, billing and business
   eligibility. Assign the app and WABA to a system user with
   `whatsapp_business_management` and `whatsapp_business_messaging`. Check expiry.
   Do not migrate an existing number. Respect opt-outs and template rules.

## Scheduler and rollback

Keep AI, automatic replies, broadcasts and automation rules off. After HTTPS and
server credentials are verified, use the CRM scheduler only. Confirm the shortest
supported interval and Node path in hPanel. Schedule `node scripts/crm-cron.mjs automations`
every minute if available and `node scripts/crm-cron.mjs flows` every five minutes.
Run from the CRM root with the secret supplied privately to the job environment.
If cron does not inherit the app environment, use Node's `--env-file` pointing to a
private file outside web roots with only the cron secret. The script sends it in
`x-cron-secret` and rejects redirects. Never put the value on the command line.

Before enabling traffic verify TLS, login, two user roles, password reset, inbox,
contacts, pipeline, templates, settings, private media, and both cron endpoints.
Requests without the scheduler header must fail. No connected status until real messages pass.
On a failed release keep jobs stopped, revert the application change on a branch,
review the private registration controls, then redeploy the last verified secure
revision. For a first deployment with no known-good release, keep the CRM offline.
Preserve database state, encrypted credentials and the original key. Do not reset the database.
