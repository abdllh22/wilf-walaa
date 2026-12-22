# Walaa Platform — Custom Domain Handover

This repository is intentionally domain-independent. Pages use relative links and the Supabase browser settings are centralized in `/config.js`.

## Current services
- Frontend project: Vercel `walaa-admin`
- Git repository: `abdllh22/wilf-walaa`, branch `main`
- Supabase project: `afymnkgvypiwdncqfxkx`
- Current Vercel production hostname: `https://walaa-admin.vercel.app`

## When the custom domain is purchased

1. Add the domain to the existing Vercel project `walaa-admin` (do not create a new project).
2. Apply the DNS records Vercel provides at the domain registrar. Wait until Vercel marks the domain verified and HTTPS is active.
3. In Supabase Authentication URL Configuration:
   - Set Site URL to the chosen canonical HTTPS domain.
   - Add the canonical domain and any required subdomain callback URLs to Redirect URLs, for example:
     - `https://YOUR_DOMAIN`
     - `https://YOUR_DOMAIN/**`
     - `https://www.YOUR_DOMAIN/**` only if www is actually configured.
   - Keep the existing Vercel hostname in Redirect URLs during transition/testing.
4. Verify email confirmation and password-reset redirects from the new hostname. Configure a verified sender domain and SMTP provider before relying on production email delivery.
5. Test merchant registration, supervisor registration, supervisor approval, supervisor login, admin login, and report submission/review.
6. Choose one canonical host (with or without www) and configure the other as a redirect in Vercel.

## Important security notes
- `config.js` contains only the Supabase project URL and browser publishable key. These are intended for browser use.
- Never add a Supabase `service_role` key, database password, SMTP password, or private certificate to GitHub or browser JavaScript.
- Keep role enforcement in Supabase RLS and server-side functions. Hiding a page or button is not authorization.
- The supervisor dashboard currently reads existing organizations and merchant registration requests and supports supervisor reports. It does not yet implement a complete subscription ledger, invoices, payment reconciliation, or live social-media integrations.

## Current known readiness boundary
The application can be deployed and tested on the Vercel hostname before a custom domain is bought. Buying a domain should require configuration changes (Vercel domain/DNS and Supabase Auth URL allowlist/Site URL), not a rewrite of the application. Email delivery may additionally require SMTP and sender-domain verification.
