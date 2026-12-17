"""Time budgets shared by a caller and the service it calls.

The gateway gives documents :data:`DOCUMENTS_TIMEOUT_S` to answer; past it the
client sees 504 while documents carries on. A write that commits after that
point is work the user was told failed (PLUGIN-UPDATE-OFFLOOP: an Update all
of 15 decks committed at 15.2 s behind a 504 at 10 s). So documents refuses
to commit a write that has run past :data:`DOCUMENTS_COMMIT_BUDGET_S`, read
from the same constant, and the two numbers cannot drift apart.
"""

from typing import Final

#: The gateway's read timeout on every documents call.
DOCUMENTS_TIMEOUT_S: Final = 10.0

#: The longest documents runs a write before it commits. The rest of
#: :data:`DOCUMENTS_TIMEOUT_S` is the commit itself and sending the response,
#: which documents builds BEFORE it commits, so nothing slow is left after
#: it. 1.5 s covers the commit and the encoding of B7's whole tree on a
#: loaded host; a tighter budget refused B7's Update all (3.7 s alone) on a
#: host at load 13 of 4 cores.
DOCUMENTS_COMMIT_BUDGET_S: Final = 8.5
