# CRM V2 Calling — Phase 1

Preserve existing CRM and production main branch. No paid services or automatic outbound calls enabled.

## Implementation requirements
- Account-scoped call history linked to existing contact IDs, with RLS and existing role checks.
- Manual click-to-call using tel links initially; do not claim call completion from a link click.
- Disabled-by-default gateway adapter; authenticated device enrollment, signed callbacks, replay prevention, idempotent status events.
- Consent and opt-out checks, rate limits, audit trail, reseller-safe routing.
- Android SIM device compatibility and telecom compliance must be verified before real calling; IVR and AI voice require a compatible media gateway.
- Additive migrations only; staging tests for tenant isolation, permissions, existing inbox and orders, and rollback before production approval.

## Status
Planning only. No application code, migration, gateway or deployment has been completed.
