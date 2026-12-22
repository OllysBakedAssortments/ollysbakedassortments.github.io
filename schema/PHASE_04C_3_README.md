# Phase 04C.3 — Server pricing snapshot foundation

Combined cart planning returns a deterministic SHA-256 pricingFingerprint and pricingSnapshot. Optional expectedPricingFingerprint on planning detects changed prices/composition; single-pack hold requires a matching fingerprint before any reservation write. The fingerprint is not a signed authorization or proof of customer consent. Existing legacy price mismatch guard remains. Snapshot is stored in existing selection_json for new holds. No migration.

Keep ENABLE_GIRAFFE_PACK_CHECKOUT disabled. Existing browser hold bridge does not submit the fingerprint and therefore fails closed if enabled. Browser quote acceptance, standalone checkout reconciliation, atomic catalog revision checks and settlement integration remain outstanding. Do not enable pack checkout. Staging Worker unchanged.

Deploy both synchronized production Worker copies in repository; validate in isolated environment before production deployment. Tests: node tests/test_03d_fix_routes.mjs and test_04b2_cart.mjs, test_04b3_cart.mjs, test_04b4_cart.mjs under tests/. No live data used.
