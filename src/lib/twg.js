// Teamwork Graph (read-only, Preview). Used to answer "who should I talk to
// about this decision?" with the decider's teams, the source page's owners and
// contributors, and the goals the work item rolls up to.
//
// Every query degrades to an empty result: a missing scope or an empty graph
// must never break the issue panel.
import { asUser } from '@forge/api';

export const userAri = (accountId) => `ari:cloud:identity::user/${accountId}`;
export const pageAri = (cloudId, pageId) => `ari:cloud:confluence:${cloudId}:page/${pageId}`;
export const issueAri = (cloudId, issueId) => `ari:cloud:jira:${cloudId}:issue/${issueId}`;

// The Teamwork Graph gateway requires a named operation shaped
// `<company>_<operation>`; anonymous or CamelCase names are rejected.
async function query(gql, variables, label) {
  const operationName = gql.match(/query\s+([A-Za-z0-9_]+)/)?.[1];
  try {
    const res = await asUser().requestTeamworkGraph(gql, variables, operationName);
    const body = await res.json();
    if (body?.errors?.length) {
      console.warn(`[precedent] TWG ${label} errors`, JSON.stringify(body.errors).slice(0, 500));
    }
    return body?.data ?? null;
  } catch (err) {
    console.warn(`[precedent] TWG ${label} failed`, err?.message);
    return null;
  }
}

const nodes = (connection) => (connection?.edges ?? []).map((e) => e?.node).filter(Boolean);

const accountIdFromAri = (ari) => {
  const m = String(ari ?? '').match(/user\/(.+)$/);
  return m ? m[1] : null;
};

export async function teamsForUser(accountId) {
  if (!accountId) return [];
  const data = await query(
    `query precedent_userTeams($userId: ID!) {
      atlassianUserInTeams(userId: $userId, first: 5) {
        edges { node { __typename ... on AtlassianTeam { id displayName profileUrl } } }
      }
    }`,
    { userId: userAri(accountId) },
    'teamsForUser',
  );
  return nodes(data?.atlassianUserInTeams)
    .filter((n) => n.displayName)
    .map((n) => ({ id: n.id, name: n.displayName, url: n.profileUrl ?? null }));
}

export async function pagePeople(cloudId, pageId) {
  if (!cloudId || !pageId) return { owners: [], contributors: [] };
  const id = pageAri(cloudId, pageId);
  const data = await query(
    `query precedent_pagePeople($id: ID!) {
      owners: confluencePageOwners(id: $id, first: 5) {
        edges { node { __typename ... on AtlassianUser { id accountId name } } }
      }
      contributors: confluencePageContributors(id: $id, first: 10) {
        edges { node { __typename ... on AtlassianUser { id accountId name } } }
      }
    }`,
    { id },
    'pagePeople',
  );
  const toPerson = (n) => ({ accountId: n.accountId ?? accountIdFromAri(n.id), name: n.name ?? null });
  return {
    owners: nodes(data?.owners).map(toPerson).filter((p) => p.accountId),
    contributors: nodes(data?.contributors).map(toPerson).filter((p) => p.accountId),
  };
}

export async function goalsForIssue(cloudId, issueId) {
  if (!cloudId || !issueId) return [];
  const data = await query(
    `query precedent_issueGoals($id: ID!) {
      jiraWorkItemGoals(id: $id, first: 5) {
        edges { node { __typename ... on AtlassianGoal { id name key url } } }
      }
    }`,
    { id: issueAri(cloudId, issueId) },
    'goalsForIssue',
  );
  return nodes(data?.jiraWorkItemGoals)
    .filter((n) => n.name)
    .map((n) => ({ id: n.id, name: n.name, key: n.key ?? null, url: n.url ?? null }));
}

/**
 * People, teams and goals connected to a decision (and optionally to the
 * work item it was checked against). Deciders are listed first.
 */
export async function whoToAsk(decision, { cloudId, issueId } = {}) {
  const deciders = (decision.decidedBy ?? []).filter((p) => p.accountId);
  const pageId = decision.source?.type === 'confluence-page' ? decision.source.id : null;
  // Teams of the people who decided; failing that, of whoever recorded it.
  const teamOf = deciders.length ? deciders.slice(0, 3).map((p) => p.accountId) : [decision.createdBy].filter(Boolean);

  const [people, goals, ...teamLists] = await Promise.all([
    pageId ? pagePeople(cloudId, pageId) : Promise.resolve({ owners: [], contributors: [] }),
    issueId ? goalsForIssue(cloudId, issueId) : Promise.resolve([]),
    ...teamOf.map((accountId) => teamsForUser(accountId)),
  ]);

  const seen = new Set();
  const out = [];
  const add = (person, reason) => {
    if (!person?.accountId || seen.has(person.accountId)) return;
    seen.add(person.accountId);
    out.push({ accountId: person.accountId, name: person.name ?? null, reason });
  };
  deciders.forEach((p) => add(p, 'Made the decision'));
  people.owners.forEach((p) => add(p, 'Owns the source page'));
  if (decision.createdBy && !deciders.length) add({ accountId: decision.createdBy }, 'Recorded the decision');
  people.contributors.slice(0, 4).forEach((p) => add(p, 'Contributed to the source page'));

  const teams = [];
  const teamIds = new Set();
  for (const team of teamLists.flat()) {
    if (teamIds.has(team.id)) continue;
    teamIds.add(team.id);
    teams.push(team);
  }

  return { people: out.slice(0, 6), teams: teams.slice(0, 4), goals, source: 'teamwork-graph' };
}
