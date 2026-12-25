Reading aid for `E1-wall-thicker.md`: the part was seeded from a golden's tree with new feature
ids, which made its stored face names stale. Steps 2 to 7 therefore show a loss that a part
modeled in place does not have (step 8). Step 9 shows Loft's own Duplicate and `.loft`
copy have the same loss, which is the real bug (`../probes/duplicate_repro.py`).
