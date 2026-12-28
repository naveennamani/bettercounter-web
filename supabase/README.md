# Host BetterCounter

1. Create a dedicated Supabase project and run [schema.sql](schema.sql) in its SQL editor. The schema limits each signed-in user to their own counters and entries.
2. In **Authentication → URL Configuration**, set the Site URL and allow the exact HTTPS address of your site, including the trailing slash. Use the same address for email confirmations and password resets.
3. Enable email sign-in and [set up email delivery](https://supabase.com/docs/guides/auth/auth-smtp) for your users. For [Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google), register the site’s origin and the callback URL shown by Supabase. Store the OAuth secret only in Supabase.
4. Choose a hosting option below. Replace the canonical URL and sharing URLs in [index.html](../public/index.html) with your own address before publishing.

## Static hosting

In [config.js](../public/config.js), replace the two placeholders with the project URL and the **publishable** key. Publish the contents of `public/` at your site’s root. Use HTTPS. No application server is required.

## Vercel

Import this repository and set the following values in the production environment:

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Your project URL, without the trailing slash |
| `SUPABASE_PUBLISHABLE_KEY` | Your browser key starting with `sb_publishable_` |

The included Vercel configuration publishes only the static site. Both values are visible in the browser. Never use a service-role key or secret key here.
