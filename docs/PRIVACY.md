# Precedent privacy policy

_Last updated: 24 November 2026_

Precedent is a Forge app for Jira and Confluence. It records the decisions your team makes and checks new Jira work
items against them. This policy explains what it stores and where.

## Where data lives

Precedent **runs on Atlassian**. All processing and storage happen on Atlassian's Forge platform, inside the Atlassian
site where the app is installed:

- Data is stored in Forge SQL and the Forge key-value store for that installation.
- Text is analysed by Atlassian-hosted AI models (Forge LLMs).
- Precedent does not send data to any server outside Atlassian ("no egress"), and the developer has no copy of it.
- Precedent uses no analytics or tracking services of its own.

## What Precedent stores

| Data | Why |
|---|---|
| Decision records: title, statement, rationale, rejected alternatives, tags, date, status, and a short quote and link to the source page, work item or comment | This is the decision log itself |
| Atlassian account IDs of the people who made, recorded, confirmed or acknowledged a decision | To show who decided and who to ask, and to remember acknowledgements |
| Names typed as free text in a decision (for example "platform lead") | Kept as written in the source |
| Conflict-check results for Jira work items, including short quotes from the work item | To show the result without checking again, and to avoid duplicate comments |
| App settings and short-lived job markers | To run checks and page scans |

Display names, avatars and team information are read from Atlassian when they are shown. They are not stored.

## Who can see it

People on the site see decision records according to their Jira and Confluence access. The Decision Log, work item
panel and Rovo agent read data as the signed-in user. Background checks run as the app.

When a site admin turns on MCP access, connected AI clients see the same data as the user who signed them in.

## Retention and deletion

Data is kept until it is removed from the app or the app is uninstalled. After that, Atlassian deletes it under the
Forge platform's data-retention rules.

A site admin can uninstall the app at any time from Atlassian Administration.

## Contact

Questions about this policy: see the support contact on the app's installation page.
