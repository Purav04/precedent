import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, { Inline, LoadingButton, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { call, StatusLozenge } from './shared.jsx';

const App = () => {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const polls = useRef(0);

  const load = useCallback(async () => {
    try {
      setState(await call('page.state'));
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (state?.job?.status !== 'running' || polls.current > 40) return undefined;
    const t = setTimeout(() => {
      polls.current += 1;
      load();
    }, 3000);
    return () => clearTimeout(t);
  }, [state, load]);

  const scan = async () => {
    polls.current = 0;
    try {
      await call('page.scan');
      setState((s) => ({ ...s, job: { status: 'running' } }));
    } catch (err) {
      setError(err.message);
    }
  };

  if (error) return <SectionMessage appearance="error">{error}</SectionMessage>;
  if (!state) return <Spinner />;

  const running = state.job?.status === 'running';
  const list = state.decisions ?? [];
  return (
    <Stack space="space.150">
      <Text weight="semibold">
        {list.length ? `${list.length} decision${list.length === 1 ? '' : 's'} from this page` : 'No decisions captured from this page yet'}
      </Text>
      {list.map((d) => (
        <Stack key={d.id} space="space.025">
          <Inline space="space.100" alignBlock="center">
            <Text weight="semibold">{d.ref}</Text>
            <StatusLozenge status={d.status} />
          </Inline>
          <Text weight="medium">{d.title}</Text>
          <Text size="small" color="color.text.subtle">
            {d.statement}
          </Text>
        </Stack>
      ))}
      {state.job?.status === 'done' ? (
        <Text size="small" color="color.text.subtlest">
          Last scan: {state.job.created} new, {state.job.skipped} already known.
        </Text>
      ) : null}
      {state.job?.status === 'error' ? <SectionMessage appearance="error">{state.job.error}</SectionMessage> : null}
      <Inline space="space.100" alignBlock="center">
        <LoadingButton isLoading={running} onClick={scan}>
          {running ? 'Reading this page…' : 'Scan this page'}
        </LoadingButton>
      </Inline>
      <Text size="small" color="color.text.subtlest">
        Pending decisions wait in the Decision Log review inbox until someone confirms them.
      </Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
