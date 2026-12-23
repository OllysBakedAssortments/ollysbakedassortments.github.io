# Release 2B.2 — atomic replacement and explicit browser bridge
Staging only. Keep ENABLE_MULTI_PACK_HOLDS and ENABLE_GIRAFFE_PACK_CHECKOUT disabled in production. Do not deploy Worker or run production migrations. Existing 0016 and online guard are prerequisites for staging.

The multi-pack hold route accepts an optional replaceReservationId matching the active legacy reservation. Release and new hold insertion run in one D1 batch; the existing active-cart trigger prevents replacing a protected or pack-backed hold. A failed insert rolls back the release. Existing single-pack behavior is unchanged.

OBA_CART.reserveDraftBatch() is an explicit integration API, not wired to customer controls. Requires accepted current quote, checks checkout readiness, consumes the quote before sending, rejects duplicate in-flight requests, and does not promote draft holds into payable state. Unknown or stale outcomes require reconciliation or expiry; do not retry blindly. No automatic renewal or release is implemented. Existing legacy auto-sync and cross-tab behavior need staging acceptance before exposing this API to customers. Standalone catalog payment reconciliation remains outstanding. No production data was accessed.

Tests: node tests/test_03d_fix_routes.mjs; node tests/test_release_2b2_hold.mjs; existing test_04*.mjs and test_release_2b_quote.mjs. SQLite fixture is not live D1 concurrency acceptance.
