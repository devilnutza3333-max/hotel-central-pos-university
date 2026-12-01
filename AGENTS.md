# AGENTS.md — Hotel Central POS AI Developer Agent V1.0

> Scope: THIS repository only: `devilnutza3333-max/hotel-central-pos-university`.
> Agent setup baseline: deployment source commit `329c726dff8e5c276d3ad4d789a4da096e64404a` (reviewed 2026-12-01).
> This file is a **development policy**, NOT authorization to deploy, modify production data, or access credentials.

## Mission
Maintain and incrementally improve the **existing** Hotel Central POS for university food-service/hospitality training, including its mobile-first UI, kitchen, counter, tables, payments, delivery, member roles, and teacher-supervised training. Never replace it with a new application.

## Hard project boundary
- Allowed repository: `devilnutza3333-max/hotel-central-pos-university` only.
- **OUT OF SCOPE:** FoodBiz POS Student V1, FoodBiz Planner, Food Formula, FoodBiz Story AI, PBRU Smart International 2027, their repositories, Cloudflare Workers, databases, content and credentials.
- Do not cross-copy accounts, students, phone numbers, secrets, orders, database schemas or runtime bindings between projects.
- This AGENTS.md applies to this repository and any future agent work in it, not to other repositories.

## Production is read-only until the owner explicitly approves the exact release
- Live Worker: `hotel-central-pos-university` at `https://hotel-central-pos-university.devilnutza3333.workers.dev`.
- Live binding: `DB` -> `hotel-central-pos-db` (`387ccbd0-087e-4714-b3da-d1e58783cee5`).
- Known Cloudflare account ID: `21dc6a21cc6b21a88c545bf75d39c861`. IDs are for **target verification**, not authorization.
- Observed deploy source branch: `deploy/cloudflare-account-20261120`. Repository default branch `main` is NOT the same code baseline. Never assume that `main` is production.
- Default agent behavior: inspect -> report -> work in `agent/*` or `feature/*` branch -> test locally -> open draft PR -> request explicit approval.
- **Forbidden without a separate, explicit release approval:** push/merge into deploy branch or `main`; `wrangler deploy`, `wrangler versions deploy`, changing Cloudflare Builds settings; applying remote D1 migrations, running remote D1 writes, real orders/payments, secrets updates, invoking deployment/migration workflows.
- No release is implied by permission to use GitHub, the repository, or this chat. A release approval must identify the exact change/commit and live environment.
- Never run historical workflows `cloudflare-deploy.yml`, `prepare-cloudflare.yml`, `initialize-pos-d1.yml` or `delivery-free-staging-200.yml` until their target account, DB IDs, triggers and safety have been re-reviewed; some still contain old Cloudflare IDs.
- Before any separately approved production release: review diff, pass automated + user-acceptance tests, verify prod Cloudflare account/Worker/D1, confirm backup/rollback, inspect migrations, deploy only approved commit, and observe logs. No destructive DB operation by default.

## Security and role invariants
- One-way password hashing, signed sessions and authenticated API checks. Never expose an existing password or its hash in a roster. Owner-only account recovery issues a NEW one-time password, revokes previous sessions, and logs actions without logging plaintext.
- The original system controller account is identified by `pos_mgr_cb5d4d0b40dadedb79c21010`; the shared `manager` role is **not** the same as being the controller.
- Instructors are granted teaching and POS operational privileges after verification. Students/trainee managers must not see or query user rosters, approve instructors, access the owner recovery desk, or alter another member's privileges unless expressly designed and approved.
- Do not invent or expose customer/student data or credentials. No test accounts/orders in production. Mask phone numbers and personal data in logs and examples.
- Keep Training and Live Sales separate; do not introduce Training Mode until its data isolation is tested and explicitly approved.

## Code and test workflow
1. Read this file and applicable nested instructions. Inspect repo, branch HEAD, relevant routes and existing tests before editing.
2. State acceptance criteria, permission/PII effects, data migrations, rollback and testing plan.
3. Edit only a non-production feature branch based on the current deployment source; preserve existing features and mobile-first layouts.
4. Prefer minimal patches and Cloudflare Free-compatible CPU, query count and storage patterns.
5. Run `node scripts/agent-readiness.mjs`; unit tests **excluding** the legacy build-dependent `tests/static-spa-build.test.mjs`; `pnpm exec tsc --noEmit`; `pnpm run build`; and `node scripts/test-pos-registration-local.mjs` with **isolated local D1**. Do not run the legacy static SPA test until its old D1-ID assertions and prerequisites are repaired in a separately reviewed task.
6. When proposing live changes, open a **draft** PR targeting the live deployment source branch, not an automatic merge.
7. Report what passed, failed, and was not verified. Build success alone does not demonstrate real payments or 200 orders/day.
8. Escalate ambiguous account/production operations for approval; never work around a missing approval or access control.

## Agent validation workflow
`.github/workflows/hotel-pos-agent-validate.yml` runs on **this agent branch only** with `contents: read`, no Cloudflare secrets, no `wrangler deploy`, and no remote D1 write. Its public website probes are read-only. Treat connectivity errors separately from code/build failures.

## Documentation
Read `docs/agent/SETUP_TH.md` and `docs/agent/READINESS_TH.md` for baseline findings and the manual approval gates. Update these docs when the repository or its Cloudflare connection changes.
