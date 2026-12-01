# OBA — Giraffe Pack Acceptance Owner Role Fix

## Changed file
- `crew/giraffe-pack-acceptance.html`

## Reason
`/crew/session` returns the Owner role in `session.user.role`, not `session.role`. The page incorrectly disables Check isolation for a valid Owner.

## Deploy
1. Replace `crew/giraffe-pack-acceptance.html` in the GitHub Pages repository.
2. Commit and let GitHub Pages publish. Hard-refresh the acceptance page.
3. Sign in as an Owner and click **Check isolation**.
4. The Worker endpoint will report whether `OBA_ACCEPTANCE_DB` is bound and isolated. Do not enable public pack checkout.

No Worker changes, SQL migrations, or inventory/payment writes.
