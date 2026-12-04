# Concept A refinement

- The approved dashboard is preserved in `demo/concept-a-approved.html` for visual regression. The offline export retains its dark tokens, horizontal navigation, dotted flow workspace, records table, ledger and native inspection drawer. The Django dashboard uses the same Concept A composition with its existing server-backed report, role-based links, pagination, audit and attention views.
- The masthead indicator and its CSS were removed. A normal metadata line, footer and login copy identify the data as synthetic. Required quality disclaimers remain.
- All ten supplied SVG files were copied byte-for-byte to `static/trace/brand/`. The dark masthead uses the supplied horizontal logo, mobile uses the supplied `brandmark.svg` (the filename present on disk), and the light login uses the variant with dark artwork. The favicon is embedded in the offline file and served from the same asset source in Django.
- Initial entrance, stage selection, ledger hover and dialog lifecycle share defined motion tokens. Stage changes preserve the flow graph. Drawer open and close use 320 ms and 220 ms respectively with a native modal, Escape handling, backdrop handling, restored focus and reduced-motion fallback. Report filters keep the masthead, heading and form mounted. Django cancels older report requests and keeps the latest result.
- No code under the Django domain, configuration, database migrations or fixture directories changed.

## Verification

`node scripts/test_concept_a.cjs <offline HTML>` passed for byte-identical horizontal SVG embedding, custom property definitions, fixture ratios A–H, stage selection, reduced-motion dismissal/focus restoration, and targeted filter updates in a simulated DOM. Three independent Python unit tests passed. Python and JavaScript syntax checks passed.

Direct Chrome and Playwright both exited before rendering with Crashpad `Permission denied (1100)`. No actual before/after, mobile, drawer screenshot, or screen recording was produced. Browser visuals, computed styles, responsive overflow and timing perception remain unverified. `scripts/browser_concept_a.cjs` contains the five-viewport capture and interaction sequence for an available browser. Django integration remains unverified because the local Django dependency and PostgreSQL runtime are unavailable.

Rebuild the offline export from the repo with `python3 scripts/export_demo.py <new-output-path>`. The script refuses to overwrite an existing export and rejects unresolved required CSS custom properties. The original Phase 04 runbook remains in `README.md`.
