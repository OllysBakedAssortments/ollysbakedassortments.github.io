# OBA Cookies — Phase 03D.4Q rebuilt

Only changed site/Worker files are included.

1. Back up the current `oba-checkout` Worker; merge `oba-checkout/worker.js` with the deployed Worker if the deployment is newer than this uploaded repository. Do not replace newer live changes blindly.
2. In Cloudflare main Worker Bindings, keep `OBA_DB` on production `oba-orders`; add `OBA_ACCEPTANCE_DB` on separate `oba-orders-staging`, and manually verify the **database IDs differ**.
3. Keep `ENABLE_GIRAFFE_PACK_CHECKOUT=false`, Square environment Sandbox.
4. Deploy the updated Worker and add `crew/giraffe-pack-acceptance.html` in GitHub.
5. As Owner, open `/crew/giraffe-pack-acceptance.html` and click Check isolation. Read-only route: `GET /crew/giraffe-packs/acceptance-isolation`.

This update performs **no transactions**, does not verify payment integration, and cannot by itself guarantee database isolation. It checks a known staging test drop and a known production Sandbox checkout record to detect a likely wrong binding, then fails closed if the markers do not match the expected databases.

The read-only query requires the `inventory_drops` and `checkout_attempts` tables in acceptance DB. If absent, it returns blocked.

No SQL migrations. The main production Worker remains the checkout implementation source; it is not replaced with the old staging Worker.
