# Release 2 — reservation foundation (staging candidate)
Merge files at their listed paths. Do not deploy Worker or migration to production yet.
Keep ENABLE_GIRAFFE_PACK_CHECKOUT and ENABLE_MULTI_PACK_HOLDS false in production.
On isolated staging only, verify 0009 online guard and pack reservation details exist, apply 0016, then deploy matching Worker. Enable both flags only in isolated test environment without production Square credentials. Multi-pack payment is explicitly rejected. Disable flags after testing.
The existing pack_size column stores the first size for compatibility; selection_json.multiPack and packs contain the complete composition. Consumers must not treat first size as the full order. Existing stock is held through reservation rows, not allocation deductions. Expired holds stop counting. The new insert guard applies to all active cart inserts; validate legacy reservation creation/update on staging before production migration.
Standalone checkout retains legacy prices; this patch only rejects duplicate and inherited catalog keys. Full price reconciliation, atomic price snapshot verification, browser multi-hold integration, release/renew endpoint acceptance, Square conversion and live D1 concurrency testing remain open. No production changes were made.
Public CSS removes nested section padding. Browser visual validation pending.
