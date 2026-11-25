---
name: decision-review
description: Review a proposal, spec, design doc or Jira work item against the team's existing decisions before work starts. Use it when someone asks for a review, a go/no-go, or "is this consistent with what we decided?"
allowed-tools: check-conflicts search-decisions get-decision who-to-ask
---

# Decision review

Use this procedure to review a proposal against the team's precedent.

1. **Identify the proposal.** If it is a Jira work item, use its key. Otherwise summarise the proposal in two to four
   sentences that name the concrete changes (what is added, removed, or changed, and for whom).
2. **Check it.** Call `check-conflicts` with the work item key, or with the summary as `text`.
3. **Fill the gaps.** The check sees only active decisions that match the proposal's wording. If the proposal touches an
   area the check did not mention (security, pricing, data storage, architecture), call `search-decisions` for that area.
4. **Read the conflicts closely.** For each conflict, call `get-decision` to read the rationale and the rejected
   alternatives. A proposal that revives a rejected alternative is a conflict even if the wording differs.
5. **Find the people.** For each real conflict, call `who-to-ask` so the author knows whom to involve.
6. **Report** in this order:
   - **Verdict:** "Consistent with precedent", "Needs a decision change", or "Needs clarification".
   - **Conflicts:** each with its reference, the specific clash, the original rationale, and the people to involve.
   - **Aligned decisions** that the proposal relies on (one line each).
   - **Open questions** where the proposal is too vague to judge.
7. Do not log or supersede decisions during a review. Offer it as a next step instead.
