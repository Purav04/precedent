import React, { useCallback, useEffect, useState } from 'react';
import { Box, Inline, Link, Lozenge, Spinner, Stack, Text, User, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';

/** invoke() that unwraps { ok, data, error } and throws on error. */
export async function call(name, payload = {}) {
  const res = await invoke(name, payload);
  if (!res?.ok) throw new Error(res?.error ?? 'Request failed');
  return res.data;
}

export function useRemote(name, payload, deps = []) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setState({ loading: false, data: await call(name, payload), error: null });
    } catch (err) {
      setState({ loading: false, data: null, error: err.message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload };
}

export const STATUS_APPEARANCE = {
  active: 'success',
  pending: 'inprogress',
  superseded: 'moved',
  reversed: 'removed',
  dismissed: 'default',
};

export const RELATION = {
  conflicts: { label: 'Conflicts', appearance: 'removed' },
  aligns: { label: 'Aligned', appearance: 'success' },
  related: { label: 'Related', appearance: 'default' },
};

export const ORIGIN_LABEL = {
  'confluence-decision': 'Confluence decision',
  'jira-decision': 'Jira decision',
  'ai-extracted': 'Found by Precedent',
  manual: 'Logged by a person',
};

export const StatusLozenge = ({ status }) => <Lozenge appearance={STATUS_APPEARANCE[status] ?? 'default'}>{status}</Lozenge>;

export const cardStyle = (tone = 'neutral') =>
  xcss({
    padding: 'space.150',
    borderRadius: 'border.radius',
    borderStyle: 'solid',
    borderWidth: 'border.width',
    borderColor: tone === 'conflicts' ? 'color.border.danger' : tone === 'aligns' ? 'color.border.success' : 'color.border',
    backgroundColor: tone === 'conflicts' ? 'color.background.danger' : 'elevation.surface',
  });

export const quoteStyle = xcss({
  paddingInline: 'space.150',
  paddingBlock: 'space.100',
  borderRadius: 'border.radius',
  backgroundColor: 'color.background.neutral',
});

export const tileStyle = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius',
  backgroundColor: 'color.background.neutral',
  minWidth: '140px',
});

/** "Decided 2026-08-03 by @A @B · Source: Page" */
export function DecisionMeta({ decision, showSource = true, verb = 'Decided' }) {
  const people = (decision.decidedBy ?? []).filter((p) => p.accountId);
  const names = (decision.decidedBy ?? []).filter((p) => !p.accountId && p.name).map((p) => p.name);
  return (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Text size="small" color="color.text.subtlest">
        {decision.decidedAt ? `${verb} ${decision.decidedAt}` : 'Decision date unknown'}
        {names.length ? ` by ${names.slice(0, 3).join(', ')}` : people.length ? ' by' : ''}
      </Text>
      {people.slice(0, 3).map((p) => (
        <User key={p.accountId} accountId={p.accountId} />
      ))}
      {showSource && decision.source?.url ? (
        <Link href={decision.source.url} openNewTab>
          {decision.source.title || 'Source'}
        </Link>
      ) : null}
    </Inline>
  );
}

export function WhoToAsk({ decisionId }) {
  const { loading, data } = useRemote('decision.whoToAsk', { decisionId }, [decisionId]);
  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text size="small" color="color.text.subtlest">Finding who to talk to in Teamwork Graph…</Text>
      </Inline>
    );
  }
  if (!data || (!data.people?.length && !data.teams?.length && !data.goals?.length)) return null;
  return (
    <Box xcss={quoteStyle}>
      <Stack space="space.075">
        <Text size="small" weight="semibold">Who to talk to</Text>
        {data.people.map((p) => (
          <Inline key={p.accountId} space="space.100" alignBlock="center">
            <User accountId={p.accountId} />
            <Text size="small" color="color.text.subtle">{p.reason}</Text>
          </Inline>
        ))}
        {data.teams?.length ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text size="small" color="color.text.subtle">Teams:</Text>
            {data.teams.map((t) =>
              t.url ? (
                <Link key={t.id} href={t.url} openNewTab>
                  {t.name}
                </Link>
              ) : (
                <Text key={t.id} size="small">{t.name}</Text>
              ),
            )}
          </Inline>
        ) : null}
        {data.goals?.length ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text size="small" color="color.text.subtle">This work rolls up to:</Text>
            {data.goals.map((g) =>
              g.url ? (
                <Link key={g.id} href={g.url} openNewTab>
                  {g.name}
                </Link>
              ) : (
                <Text key={g.id} size="small">{g.name}</Text>
              ),
            )}
          </Inline>
        ) : null}
      </Stack>
    </Box>
  );
}

export function timeAgo(ts) {
  if (!ts) return '';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
