# Demo dataset: "Northwind Payments"

A small, realistic set of pages and work items for testing and for the video. The story: a payments SaaS made several
decisions last quarter. New work items, some written by people who weren't there, quietly contradict them.

**Decision Log → Load sample data** creates all of this in one click: one combined page and the six work items below.
The content is in `src/lib/sample-data.js`. **Remove sample data** undoes it. The manual steps below produce the same
result.

## Confluence pages

Create these in one space (for example *Platform*). Use the editor's `/decision` element where marked **[decision]**.

### Page 1: "Identity: architecture decisions (Q3)"

> Attendees: @platform-lead, @security-lead, @pm-identity
>
> **[decision]** SAML single sign-on is only available on the Enterprise plan.
> **[decision]** We support Okta and Azure AD as identity providers; Google Workspace SSO is out of scope until 2027.
>
> Context: SSO support costs roughly $40 per seat per year in IdP fees and support load. Offering it on Free and Team
> would make those plans unprofitable. We considered a paid SSO add-on for Team and rejected it as too complex to bill.

### Page 2: "Payments platform: ADR log"

> **ADR-7: Card data.** After the PCI scoping review we agreed that we will never store raw card numbers in our own
> databases. Stripe holds card data; we keep only Stripe customer and payment-method ids.
>
> **ADR-8: Datastores.** Going forward, all new services use Postgres as their primary datastore. MongoDB was rejected
> because we lack operational expertise and it complicates backups.
>
> **ADR-9: Open question.** Whether to adopt Kafka for event streaming is still under discussion. *(Not a decision:
> Precedent should not capture this.)*

### Page 3: "Release process" (prose only: tests the review inbox)

> Following the November incident review, the team settled on a weekly release train: production deploys happen on
> Tuesdays, and there are no Friday deploys except hotfixes approved by the on-call lead.

## Jira work items

Create these after the pages have been captured.

| Work item | Expected |
|---|---|
| "Add Google SSO to the Free plan to boost sign-up conversion" | **Conflicts** with both identity decisions |
| "Cache card numbers in Redis to speed up checkout retries" | **Conflicts** with ADR-7 |
| "New ledger service: use MongoDB for flexible transaction schemas" | **Conflicts** with ADR-8 |
| "Ledger service: set up Postgres schema and migrations" | **Aligned** with ADR-8 |
| "Ship the invoices export on Friday evening" | **Conflicts** with the release train (once confirmed from the inbox) |
| "Update the onboarding email copy" | Nothing (control) |

## Rovo prompts

- "Why is SSO Enterprise-only?"
- "What have we decided about databases?"
- "Does this work item conflict with anything?" (asked from inside a work item)
- "Who should I talk to before changing the card-data decision?"
- "Supersede DEC-1: SAML SSO is available on Team and Enterprise, because our IdP contract now includes it."

## Claude Code (MCP)

> "Implement PAY-3: add a MongoDB-backed ledger service."

Expected: the agent calls `check-conflicts`, reports the ADR-8 conflict, and asks before continuing.
