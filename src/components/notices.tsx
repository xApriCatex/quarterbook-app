// The bar that says what just happened: "Saved −£12.50 · Repairs" or "Entry deleted. Undo".
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { attempt } from '@/components/attempt';
import { fresh, retryRead, SAVE_FAILED, SAVING, undoDelete, useNotices } from '@/lib/store';
import { F, themed } from '@/theme';

const READ_FAILED_BAR = "Quarterbook couldn't open your saved records. Nothing is being saved, so nothing is overwritten. Close Quarterbook fully and open it again.";
const problemText = (k: number) =>
  `${k === 1 ? 'Some saved data' : `${k} saved records`} couldn't be read. Saving is paused to protect the original records.`;

export function SaveWarning() {
  const n = useNotices();
  const st = useSt();
  const message = n.saveFailed ? SAVE_FAILED : n.readFailed ? READ_FAILED_BAR : n.problem ? problemText(n.problem)
    : n.savingSlowly ? SAVING : n.cleanupOwed ? 'Your book was cleared. Quarterbook still needs to remove some old copies.' : '';
  useEffect(() => {
    if (message && Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  if (!message) return null;
  return (
    <View style={st.bar} accessibilityLiveRegion="polite">
      <Text style={st.text}>{message}</Text>
      <Pressable onPress={() => retryRead()} accessibilityRole="button" accessibilityLabel="Try again" hitSlop={12}>
        <Text style={[st.text, st.action]}>Try again</Text>
      </Pressable>
    </View>
  );
}

export function Notices() {
  const n = useNotices(); // selected state only: the bar never calls into the store while it draws
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // A message newer than the last tick counts as fresh; one stamped before the phone's clock was moved back does not stick.
  const deleted = n.deleted && fresh(n.deleted.at, now, 8000) ? n.deleted : null;
  const flash = n.flash && fresh(n.flash.at, now, 5000) ? n.flash : null;
  const st = useSt();
  // VoiceOver ignores accessibilityLiveRegion (Android only), so each new message is spoken once on iOS (rule 41l).
  const spoken = deleted ? `deleted:${deleted.at}` : flash ? `flash:${flash.at}` : '';
  const words = deleted ? 'Entry deleted. Undo is available.' : flash ? flash.text : '';
  useEffect(() => {
    if (spoken && Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(words);
  }, [spoken]); // eslint-disable-line react-hooks/exhaustive-deps -- once per message, not on every tick
  if (deleted) {
    return (
      <View style={st.bar} accessibilityLiveRegion="polite">
        <Text style={st.text}>Entry deleted.</Text>
        <Pressable onPress={() => attempt(() => undoDelete(deleted), "Couldn't undo")} accessibilityRole="button" accessibilityLabel="Undo delete" hitSlop={12}>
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
