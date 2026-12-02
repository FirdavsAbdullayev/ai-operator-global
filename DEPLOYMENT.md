# AI Operator deployment status

This is a frontend implementation, not a production-ready SaaS. No real accounts, organization records, conversations, payments, AI inference or bot connections are simulated. Integration-dependent controls intentionally remain unavailable.

## Required next steps

1. Link the existing database project using Lovable Settings → General → External Supabase. Do not provision a replacement project.
2. Confirm the connection is available to the app before creating the tenant schema, private profile data, memberships, roles and RLS. Create explicit tests for cross-organization access and administrator permissions.
3. Configure authentication, signup confirmation and password recovery. Implement protected workspace routes only after an actual auth client exists.
4. Implement server-side activation, subscriptions and usage enforcement. The supplied brief gives plan prices but not numeric monthly limits; do not invent them.
5. Configure private document storage and real document parsing/retrieval; require tenant membership for every read and write.
6. Create one bot per organization through BotFather. Store tokens only on the trusted server, validate each bot and configure a verified webhook. Never include tokens in browser responses or logs.
7. Rotate the Gemini credential exposed in chat. Store only the replacement in Project Settings → Secrets, never in a `VITE_*` variable. No exposed credential was saved or used by this implementation. Connect the user's own-account provider through a secure integration once credentials and the backend are ready.
8. Configure speech services before enabling voice controls. Configure a separate telephone provider before enabling telephone calls. The administrator contact link is an ordinary phone link, not an AI calling integration.
9. Connect a real payment provider before presenting checkout or payment success. Until then, plan activation is administrator-managed.
10. Persist selected language and theme in owner-only profile preferences; currently these apply only during the browsing session, with the device theme detected at startup.

## Runtime architecture

- App server operations must use TanStack Start server functions, not Supabase Edge Functions.
- Telegram/provider callbacks belong under `src/routes/api/public/`, and must verify the caller inside the handler.
- Cloudflare Worker runtime compatibility must be checked before adding any server dependency.
- Use generated authenticated clients and tenant RLS. Never use a privileged key for ordinary user operations.
- No private credentials or server environment variables have been added yet. Document exact required names when integrations are implemented rather than invent configuration that the app does not consume.

## Verified in this implementation

- Home and 19 separate content routes load with unique metadata.
- Public navigation, English language switching and theme switching work in the live browser.
- Mobile public and workspace menus navigate correctly with no horizontal overflow at 390px.
- No JavaScript runtime errors observed during public page checks.
- Tests verify Free = 0, Pro = 149000, Business = 399000 UZS/month and activation number +998902610605.

## Release gates still blocked

Registration, login/logout, password recovery, organization creation, activation, administrator authorization, RLS isolation, knowledge CRUD/uploads, real retrieval, Telegram webhook/message flows, voice processing, subscriptions and payment confirmation require the existing backend and real provider configuration. They have not been tested and must pass before publishing this as an operational SaaS.