# ui-checks

Two stdlib-only Python scripts copied unchanged from [codeswithroh/tastemaker](https://github.com/codeswithroh/tastemaker) (MIT, see `LICENSE-tastemaker`). The `ui-review` skill runs them as optional triage; their findings are leads, not verdicts.

```bash
python3 scripts/ui-checks/anti_slop_scan.py <changed files> --fail-on none --max-findings 20
python3 scripts/ui-checks/check_contrast.py '#1a1a1a' '#ffffff'
python3 scripts/ui-checks/check_contrast.py --matrix text=#1a1a1a bg=#ffffff accent=#0a7
```

Known noise in this project: an em dash used as an empty-value glyph (for example in `RollingNumber`) is not copy, and the landing page gradient text is a deliberate choice. `anti_slop_scan` may point to `references/copy-voice.md`; that file belongs to tastemaker and is not installed here.
