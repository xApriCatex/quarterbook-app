// The app lock's cover (Pro). With the lock on, the book is covered at launch and whenever Quarterbook goes to the
// background, and shows again after Face ID or the passcode. The cover also goes up when the app is only paused (the
// app switcher), so the switcher's picture never shows the figures. With the lock off, nothing is ever covered.
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { lockIsOn, onLockChange, unlock } from '@/lib/lock';
import { useC } from '@/theme';

import { Body, Button, Title } from './ui';

type Gate = 'checking' | 'locked' | 'open';

export function LockGate({ children }: { children: ReactNode }) {
  const c = useC();
  const [gate, setGate] = useState<Gate>('checking');
  const [paused, setPaused] = useState(false);
  const on = useRef(false);
  const asking = useRef(false);

  const tryUnlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      if (await unlock()) setGate('open');
    } finally {
      asking.current = false;
    }
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      on.current = await lockIsOn();
      if (!live) return;
      if (!on.current) { setGate('open'); return; }
      setGate('locked');
      await tryUnlock();
    })();
    const sub = AppState.addEventListener('change', s => {
      if (s === 'inactive') { if (on.current) setPaused(true); return; }
      if (s === 'background') {
        void lockIsOn().then(v => { on.current = v; if (v) setGate('locked'); });
        return;
      }
      if (s === 'active') {
        setPaused(false);
        void lockIsOn().then(v => {
          on.current = v;
          if (!v) setGate('open');
          else setGate(g => { if (g === 'locked') void tryUnlock(); return g; });
        });
      }
    });
    // A lock just turned on in Settings covers the app switcher at once, not only after the next trip to the background.
    const off = onLockChange(v => { on.current = v; });
    return () => { live = false; sub.remove(); off(); };
  }, [tryUnlock]);

  const covered = gate !== 'open' || paused;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={covered}>
        {children}
      </View>
      {covered ? (
        <View style={[StyleSheet.absoluteFill, st.cover, { backgroundColor: c.bg }]} accessibilityViewIsModal>
          {gate === 'locked' ? (
            <>
              <Title>Quarterbook is locked</Title>
              <Body>Use Face ID or your passcode to open your records.</Body>
              <Button label="Unlock" big onPress={() => void tryUnlock()} hint="Asks for Face ID or your passcode" />
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  cover: { justifyContent: 'center', padding: 24, gap: 16 },
});
