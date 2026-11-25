import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useBigText } from '@/components/ui';
import { category } from '@/lib/categories';
import { fmtSigned } from '@/lib/money';
import type { Business, Entry } from '@/lib/model';
import { fmtRelative } from '@/lib/taxyear';
import { F, NUM, themed, useC } from '@/theme';

export function openEntry(id: string) {
  router.push({ pathname: '/add', params: { id } });
}

/** One line of the book: "Screwfix" over "Today · Repairs and maintenance · Plumbing", amount on the right. Tap to change it. */
export function EntryRow({ e, business, today, showBusiness }: { e: Entry; business?: Business; today: string; showBusiness: boolean }) {
  const st = useSt();
  const c = useC();
  const big = useBigText();
  const cat = category(e.category)?.name ?? 'Uncategorised';
  const sub = [fmtRelative(e.date, today), e.title ? cat : null, showBusiness ? business?.name : null].filter(Boolean).join(' · ');
  const amount = fmtSigned(e.amount, e.flow);
  return (
    <Pressable onPress={() => openEntry(e.id)} style={({ pressed }) => [st.row, big && st.stacked, pressed && { backgroundColor: c.cardHigh }]}
      accessibilityRole="button" accessibilityLabel={`${e.title || cat}, ${sub}, ${e.flow === 'in' ? 'money in' : 'money out'} ${amount}`}
      accessibilityHint="Opens the entry to change or delete it">
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Text style={st.what}>{e.title || cat}</Text>
        <Text style={st.sub}>{sub}</Text>
      </View>
      <Text style={[st.amount, e.flow === 'in' && { color: c.income }]}>{amount}</Text>
    </Pressable>
  );
}

const useSt = themed(c => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 11, minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 4 },
  what: { fontFamily: F.sans, fontSize: 17, lineHeight: 22, color: c.text },
  sub: { fontFamily: F.sans, fontSize: 14, lineHeight: 19, color: c.muted },
  amount: { fontFamily: F.sans, fontSize: 17, lineHeight: 22, fontWeight: '600', color: c.text, ...NUM },
}));
