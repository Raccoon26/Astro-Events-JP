# Validation record
- v1 ZIP: SHA-256 ba4fb054d36e5774f8169c97b9518bb8c333827e6e91cffc4c8eca41b98b2a04; local 66 original files compared byte-for-byte (no edits).
- v2 24 mobile PNG (780×1688), 8 admin PNG (1280×800), supplementary scroll/overview images: decoded and verified.
- 14 visual placeholders byte-identical to v1 assets.
- Node syntax and DOM-stub rendering of all 32 screen routes and 5 v1 fallback paths: passed. Internal route targets and image paths checked.
- Browser runtime binary was unavailable; no live browser or Flutter runtime test. PNG images rendered with a static layout renderer, not browser screenshots.
- No GitHub write, code deployment, actual data collection, notification, remote API, or production state changes. Existing CI 850 tests not re-run in this design-only workspace.
