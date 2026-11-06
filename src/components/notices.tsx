// The bar that says what just happened: "Saved −£12.50 · Repairs" or "Entry deleted. Undo".
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { lastFlash, recentlyDeleted, undoDelete, useData } from '@/lib/store';
import { F, themed } from '@/theme';

export function Notices() {
  useData(); // re-render when something is saved or deleted
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const deleted = recentlyDeleted(now); // a message newer than the last tick counts as fresh
  const flash = lastFlash(now);
  const st = useSt();
  if (deleted) {
    return (
      <View style={st.bar} accessibilityLiveRegion="polite">
        <Text style={st.text}>Entry deleted.</Text>
        <Pressable onPress={undoDelete} accessibilityRole="button" accessibilityLabel="Undo delete" hitSlop={12}>
          <Text style={[st.text, st.action]}>Undo</Text>
        </Pressable>
      </View>
    );
  }
  if (flash) return <View style={st.bar} accessibilityLiveRegion="polite"><Text style={st.text}>{flash.text}</Text></View>;
  return null;
}

const useSt = themed(c => StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: c.text, borderRadius: 12,
    paddingHorizontal: 16, paddingVertical: 12 },
  text: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, color: c.bg, flexShrink: 1 },
  action: { fontWeight: '700', textDecorationLine: 'underline' },
}));
