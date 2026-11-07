// The bar that says what just happened: "Saved −£12.50 · Repairs" or "Entry deleted. Undo".
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { attempt } from '@/components/attempt';
import { dismissProblem, retryRead, undoDelete, useNotices } from '@/lib/store';
import { F, themed } from '@/theme';

export function Notices() {
  const n = useNotices(); // selected state only: the bar never calls into the store while it draws
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // A message newer than the last tick counts as fresh.
  const deleted = n.deleted && now - n.deleted.at < 8000 ? n.deleted : null;
  const flash = n.flash && now - n.flash.at < 5000 ? n.flash : null;
  const st = useSt();
  if (deleted) {
    return (
      <View style={st.bar} accessibilityLiveRegion="polite">
        <Text style={st.text}>Entry deleted.</Text>
        <Pressable onPress={() => attempt(undoDelete, "Couldn't undo")} accessibilityRole="button" accessibilityLabel="Undo delete" hitSlop={12}>
          <Text style={[st.text, st.action]}>Undo</Text>
        </Pressable>
      </View>
    );
  }
  if (n.readFailed) {
    return (
      <View style={st.bar} accessibilityLiveRegion="polite">
        <Text style={st.text}>Quarterbook couldn&apos;t open your saved records. Nothing is being saved, so nothing is overwritten. Close Quarterbook fully and open it again.</Text>
        <Pressable onPress={() => retryRead()} accessibilityRole="button" accessibilityLabel="Try again" hitSlop={12}>
          <Text style={[st.text, st.action]}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  const unreadable = n.problem;
  if (unreadable) {
    return (
      <View style={st.bar} accessibilityLiveRegion="polite">
        <Text style={st.text}>{unreadable === 1 ? 'Some saved data' : `${unreadable} saved records`} couldn&apos;t be read and {unreadable === 1 ? 'is' : 'are'} left out. A copy was kept. Restore a backup if something is missing.</Text>
        <Pressable onPress={dismissProblem} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={12}>
          <Text style={[st.text, st.action]}>OK</Text>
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
