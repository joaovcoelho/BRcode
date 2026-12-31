/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef, useState, type RefObject} from 'react';
import {
  Animated,
  AppState,
  Easing,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewInstance,
} from 'react-native';
import {hide} from '../keyboard/controller';
import {useKeyboardInset} from '../layout';
import {Pressable} from '../Pressable';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {useReducedMotion} from '../useReducedMotion';
import {
  dismissBubble,
  getBubble,
  hoverPath,
  place,
  setBubbleRoom,
  showBubble,
  useBubble,
  useBubbleObstacles,
  useBubbleRoom,
  type Bubble,
  type Rect,
  type Tail,
} from './bubble';

const TOUCH = 48;
const TAIL_WIDTH = 12;
const TAIL_SIDE = TAIL_WIDTH / Math.SQRT2;
const ENTER_MS = 300;
const EXIT_MS = 150;
const HOVER_MS = 3000;
const BUILD_UP_MS = 600;
const BACK = 8;
/** Under this Android shows no keyboard, only its thin bar for a physical one. */
const KEYBOARD_OPEN = 100;

/** The two outer sides of a square turned 45 degrees, by where its point goes. */
const OUTLINE = {
  left: {borderLeftWidth: 1, borderBottomWidth: 1},
  right: {borderRightWidth: 1, borderTopWidth: 1},
  down: {borderRightWidth: 1, borderBottomWidth: 1},
  up: {borderLeftWidth: 1, borderTopWidth: 1},
};

type ViewProps = {
  bubble: Bubble;
  leaving: boolean;
  onGone: () => void;
  box: Rect;
  still: RefObject<boolean>;
};

function BubbleView({bubble, leaving, onGone, box, still}: ViewProps) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  const obstacles = useBubbleObstacles();
  const [width, setWidth] = useState(0);
  const [values] = useState(() => ({grow: new Animated.Value(0), away: new Animated.Value(0), turn: new Animated.Value(0), amp: new Animated.Value(0)}));
  const {grow, away, turn, amp} = values;
  const measured = width > 0;
  const height = Math.min(40, z(36));
  const local = (r: Rect) => ({...r, x: r.x - box.x, y: r.y - box.y});
  // The app's root ends at the top of the keyboard, and so does this layer.
  const at = place(
    {...bubble, panel: local(bubble.panel), field: bubble.field && local(bubble.field)},
    {width, height},
    box,
    box.height,
    Object.values(obstacles).map(local),
  );
  const room = at.inside && !bubble.field && measured ? Math.min(box.height, local(bubble.panel).y + bubble.panel.height) - at.y : 0;
  useEffect(() => {
    if (!leaving) {
      setBubbleRoom(room);
    }
  }, [room, leaving]);

  useEffect(() => {
    if (!measured) {
      return;
    }
    if (still.current) {
      grow.setValue(1);
      return;
    }
    Animated.timing(grow, {toValue: 1, duration: ENTER_MS, easing: Easing.out(Easing.back()), useNativeDriver: true}).start();
  }, [measured, grow, still]);

  useEffect(() => {
    if (!measured || leaving || still.current) {
      return;
    }
    const loop = Animated.loop(Animated.timing(turn, {toValue: 1, duration: HOVER_MS, easing: Easing.linear, useNativeDriver: true}));
    const build = Animated.timing(amp, {toValue: 1, duration: BUILD_UP_MS, useNativeDriver: true});
    loop.start();
    build.start();
    return () => {
      loop.stop();
      build.stop();
    };
  }, [measured, leaving, turn, amp, still]);

  useEffect(() => {
    if (!leaving) {
      return;
    }
    if (still.current) {
      onGone();
      return;
    }
    Animated.timing(away, {toValue: 1, duration: EXIT_MS, useNativeDriver: true}).start(onGone);
  }, [leaving, away, onGone, still]);

  const path = hoverPath(width, height);
  const steps = path.map((_, i) => i / (path.length - 1));
  const hover = (axis: 'x' | 'y') => Animated.multiply(turn.interpolate({inputRange: steps, outputRange: path.map(p => p[axis])}), amp);
  const back = (distance: number) => away.interpolate({inputRange: [0, 1], outputRange: [0, distance]});
  const fade = Animated.multiply(
    grow.interpolate({inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp'}),
    away.interpolate({inputRange: [0, 1], outputRange: [1, 0]}),
  );
  const motion = still.current
    ? {opacity: measured ? 1 : 0}
    : {
        opacity: fade,
        transformOrigin: at.origin,
        transform: [
          {translateX: Animated.add(hover('x'), back(bubble.side === 'left' ? -BACK : bubble.side === 'right' ? BACK : 0))},
          {translateY: Animated.add(hover('y'), back(bubble.side === 'bottom' || bubble.side === 'none' ? BACK : 0))},
          {scale: grow.interpolate({inputRange: [0, 1], outputRange: [0.6, 1]})},
        ],
      };

  const tail = (side: Exclude<Tail, null>) => {
    const flat = side === 'left' || side === 'right';
    const stretch = at.reach / (TAIL_WIDTH / 2);
    const edgeX = side === 'left' ? 0 : side === 'right' ? width : at.tailAt;
    const edgeY = side === 'up' ? 0 : side === 'down' ? height : at.tailAt;
    return (
      <View
        testID="bubble-tail"
        style={[
          styles.tail,
          {left: edgeX - TAIL_SIDE / 2, top: edgeY - TAIL_SIDE / 2, transform: [flat ? {scaleX: stretch} : {scaleY: stretch}, {rotate: '45deg'}]},
          OUTLINE[side],
        ]}
      />
    );
  };

  return (
    <>
      <Animated.View
        testID="bubble"
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.bubble, {left: at.x, top: at.y}, motion]}>
        <View testID="bubble-pill" style={[styles.pill, {height, borderRadius: height / 2}]} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
          <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {bubble.label}
          </Text>
        </View>
        {at.tail && measured ? tail(at.tail) : null}
      </Animated.View>
      {leaving ? null : (
        <Pressable
          testID="bubble-touch"
          accessibilityRole="button"
          accessibilityLabel={bubble.spoken}
          style={[styles.touch, {left: at.x, top: at.y + (height - TOUCH) / 2, width}]}
          onPress={() => {
            dismissBubble(bubble.id);
            bubble.onPress();
          }}
        />
      )}
    </>
  );
}

/** The window's one bubble (overlays/bubble.ts), above the drawer; never blocks touches outside it. */
export function BubbleLayer() {
  const current = useBubble();
  const [kept, setKept] = useState(current);
  if (current && current !== kept) {
    setKept(current);
  }
  const still = useReducedMotion();
  const window = useWindowDimensions();
  const [measured, setBox] = useState<Rect>();
  const layer = useRef<ViewInstance>(null);
  const [gone] = useState(() => () => setKept(null));
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => state !== 'active' && dismissBubble());
    return () => listener.remove();
  }, []);
  const shown = current ?? kept;
  return (
    <View
      testID="bubble-layer"
      ref={layer}
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, styles.layer]}
      onLayout={e => {
        const {x, y, width, height} = e.nativeEvent.layout;
        setBox({x, y, width, height});
        layer.current?.measureInWindow?.((left, top) => setBox({x: left, y: top, width, height}));
      }}>
      {shown ? (
        <BubbleView
          key={shown.id}
          bubble={shown}
          leaving={!current}
          onGone={gone}
          box={measured ?? {x: 0, y: 0, width: window.width, height: window.height}}
          still={still}
        />
      ) : null}
    </View>
  );
}

/** "Hide" for the keyboard, out of a panel at the left, on the first drag of its list. */
export function useHideBubble(active: boolean) {
  const panel = useRef<ViewInstance>(null);
  const id = useRef<number>(undefined);
  const open = useKeyboardInset() >= KEYBOARD_OPEN;
  const room = useBubbleRoom();
  const [leave] = useState(() => () => {
    if (id.current !== undefined) {
      dismissBubble(id.current);
    }
  });
  useEffect(() => {
    if (!active || !open) {
      leave();
    }
  }, [active, open, leave]);
  useEffect(() => leave, [leave]);
  const show = () =>
    panel.current?.measureInWindow((x, y, width, height) => {
      id.current = showBubble({side: 'left', panel: {x, y, width, height}, label: 'Hide', spoken: 'Hide keyboard', onPress: hide});
    });
  return {
    panel,
    room,
    onLayout: () => {
      if (id.current !== undefined && getBubble()?.id === id.current) {
        show();
      }
    },
    onDrag: ({nativeEvent}: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (active && open && nativeEvent.contentSize.height > nativeEvent.layoutMeasurement.height) {
        show();
      }
    },
  };
}

// Over the portrait drawer (zIndex 10), so its dimmed area does not take the tap.
const styles = StyleSheet.create({layer: {zIndex: 20, elevation: 20}});

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    bubble: {position: 'absolute'},
    pill: {
      justifyContent: 'center',
      paddingHorizontal: 12,
      maxWidth: 240,
      backgroundColor: tokens.menuBg,
      borderWidth: 1,
      borderColor: tokens.outline,
      elevation: 4,
    },
    label: {color: tokens.menuFg, fontSize: Math.min(15, z(13))},
    tail: {
      position: 'absolute',
      width: TAIL_SIDE,
      height: TAIL_SIDE,
      backgroundColor: tokens.menuBg,
      borderColor: tokens.outline,
      elevation: 4,
    },
    touch: {position: 'absolute', height: TOUCH, borderRadius: TOUCH / 2, overflow: 'hidden', elevation: 4},
  });
