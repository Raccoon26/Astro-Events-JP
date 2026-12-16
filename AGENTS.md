# Development contract

Work only in this repository. Read REQUIREMENTS.md, PROJECT_STATUS.md and the applicable DEV_ROADMAP.md entry before each DEV. Do not start the next DEV without the user.

Cloudflare operations permanently target account `1514f5aa90cda572796a699965567bee`. Verify the account in configuration, bindings, API scope and environment before any remote operation. Stop on mismatch or insufficient authorization. Use only named Astro-Events-JP resources. Account-wide aggregate usage is required for budget protection. Existing approval boundaries and the Workers Free requirement still apply.

Use the existing external checkout on E:/Astro-Events-JP/repo on the current Windows host (D:/Astro-Events-JP/repo in historical reports). Source scripts/environment.ps1 before package/tool operations. The path check uses the checkout's actual drive and never falls back to C. Cloud runners must explicitly identify themselves and never claim local drive validation. Cleanup defaults to Dry Run; only owned, unchanged project temporary files are eligible for deletion. Never delete through links.

At completion: review all changes, audit requirement coverage and regressions, run npm run check, update documents/status, commit on the requested DEV branch, push, create/update a main PR, wait for all required CI and approvals, repair failures, and enable Auto Merge or merge safely with an expected head SHA. Verify merge and fetch latest main. No force push, protection bypass/removal, test deletion to hide failures, branch deletion, or overwriting others' work. If blocked, retain PR and record exact evidence and user action. See GITHUB_WORKFLOW.md and RELEASE_CHECKLIST.md.
