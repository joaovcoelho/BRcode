/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The screens of background agent work: what a notification's buttons open, and the message after a kill.

import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, ToastAndroid, View} from 'react-native';
import {
  onNotificationAction,
  setAgentContext,
  startAgentWork,
  stopAgentWork,
  stopPlan,
  whenSessionsKnown,
  type AgentContext,
  type StopPlan,
  type UiAction,
} from './agentWork';
import {hide as hideKeyboard} from './keyboard/controller';
import {CardModal} from './overlays/CardModal';
import {Pressable} from './Pressable';
import {useStyles, useThemeTokens, type Chrome} from './shell/useChrome';

type Props = AgentContext & {
  /** The session asked for is there: show it, with nothing over it. */
  onOpenSession: (key: string) => void;
  /** It is not there (yet): show the agent list. */
  onShowAgents: () => void;
  onSessionClosed: () => void;
  /** Closes what would lie over the Stop question. */
  onUncover: () => void;
  /** The message after a kill is up. */
  killed: boolean;
  onKilledClose: () => void;
  onDeviceCheck: () => void;
};

type Stop = {plan: StopPlan; state: 'ask' | 'stopping' | 'failed'};
type Wanted = {action: Exclude<UiAction, {kind: 'toast'}>; known: boolean; /** The agent list was opened for it. */ listed?: boolean};

// Android's own toast: the app's lies under the agent list, where these are often said.
const say = (text: string) => ToastAndroid.show(text, ToastAndroid.LONG);

function stopWarning({restart, terminalIds}: StopPlan): string {
  if (!restart) {
    return 'The running command is interrupted. The terminal keeps its text.';
  }
  const extensions = 'All extensions restart. Open agent sessions can close, and work that is not saved can be lost.';
  return terminalIds.length ? `Terminal commands are interrupted. ${extensions}` : extensions;
}

export function AgentWorkBridge(props: Props) {
  const styles = useStyles(makeStyles);
  const tokens = useThemeTokens();
  const [stop, setStop] = useState<Stop | null>(null);
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const latest = useRef(props);
  latest.current = props;

  // Before the first paint: a cold start from a notification draws its destination first.
  useLayoutEffect(() => {
    startAgentWork();
    return onNotificationAction(action => {
      if (action.kind === 'toast') {
        say(action.text);
        return;
      }
      const job: Wanted = {action, known: false};
      setWanted(job);
      void whenSessionsKnown().then(() => setWanted(now => (now === job ? {...job, known: true} : now)));
    });
  }, []);

  const {agents, sessions, shownKey} = props;
  useEffect(() => setAgentContext({agents, sessions, shownKey}));

  // "That session is closed" and "Nothing is running" are only said once the sessions are known.
  useLayoutEffect(() => {
    if (!wanted) {
      return;
    }
    const {action, known} = wanted;
    if (action.kind === 'openSession') {
      if (latest.current.sessions.some(s => s.key === action.key)) {
        latest.current.onOpenSession(action.key);
      } else {
        // Once: asking again on each render would fight a user who closes it.
        if (!wanted.listed) {
          wanted.listed = true;
          latest.current.onShowAgents();
        }
        if (!known && !action.key.startsWith('ext:')) {
          return;
        }
        if (!action.key.startsWith('ext:')) {
          say('That session is closed');
          latest.current.onSessionClosed();
        }
      }
    } else {
      const plan = stopPlan();
      if (!plan.lines.length && !known) {
        return;
      }
      hideKeyboard();
      latest.current.onUncover();
      setStop({plan, state: 'ask'});
    }
    setWanted(null);
  }, [wanted, sessions]);

  const run = (plan: StopPlan) => {
    setStop({plan, state: 'stopping'});
    stopAgentWork(plan).then(
      () => {
        setStop(null);
        say('Agent work stopped');
      },
      () => setStop({plan, state: 'failed'}),
    );
  };
  const button = (label: string, onPress: () => void, primary = false) => (
    <Pressable style={[styles.btn, primary && styles.primary]} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      <Text style={primary ? styles.primaryText : styles.text}>{label}</Text>
    </Pressable>
  );
  const close = () => stop?.state !== 'stopping' && setStop(null);
  const nothing = stop?.state === 'ask' && !stop.plan.lines.length;

  return (
    <>
      <CardModal visible={!!stop} onClose={close} title={stop?.state === 'ask' && !nothing ? 'Stop all agent work?' : undefined}>
        {!stop ? null : nothing ? (
          <>
            <Text style={styles.text}>Nothing is running.</Text>
            <View style={styles.row}>{button('Close', close, true)}</View>
          </>
        ) : stop.state === 'stopping' ? (
          <View style={styles.busy}>
            <ActivityIndicator color={tokens.fg} />
            <Text style={styles.text} accessibilityLiveRegion="polite">Stopping</Text>
          </View>
        ) : stop.state === 'failed' ? (
          <>
            <Text style={styles.text} accessibilityLiveRegion="polite">Could not stop</Text>
            <View style={styles.row}>
              {button('Cancel', close)}
              {button('Try again', () => run(stop.plan), true)}
            </View>
          </>
        ) : (
          <>
            {stop.plan.lines.map((line, i) => (
              <Text key={i} style={styles.text}>{line}</Text>
            ))}
            <Text style={styles.detail}>{stopWarning(stop.plan)}</Text>
            <View style={styles.row}>
              {button('Cancel', close)}
              {button('Stop', () => run(stop.plan), true)}
            </View>
          </>
        )}
      </CardModal>
      <CardModal visible={props.killed} onClose={props.onKilledClose}>
        <Text style={styles.text}>Android stopped BRcode while an agent was working.</Text>
        <View style={styles.row}>
          {button('Close', props.onKilledClose)}
          {button(
            'Device Check',
            () => {
              props.onKilledClose();
              props.onDeviceCheck();
            },
            true,
          )}
        </View>
      </CardModal>
    </>
  );
}

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    text: {color: tokens.fg},
    detail: {color: tokens.fgDim, marginTop: 8},
    busy: {flexDirection: 'row', alignItems: 'center', gap: 8},
    row: {flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12},
    btn: {minHeight: 48, minWidth: 48, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 4},
    primary: {backgroundColor: tokens.buttonBg},
    primaryText: {color: tokens.buttonFg, fontWeight: '600'},
  });
