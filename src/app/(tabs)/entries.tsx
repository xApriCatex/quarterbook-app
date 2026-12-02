// Every entry, newest first, by month. Filter by income source; tap one to change or delete it.
import { useMemo, useState } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EntryRow } from '@/components/entry-row';
import { Notices, SaveWarning } from '@/components/notices';
import { Chip, Chips, HEADING_MAX, Muted, Title } from '@/components/ui';
import { fmtMoney } from '@/lib/money';
import { choiceNames, type Entry } from '@/lib/model';
import { activeBusinesses, useData } from '@/lib/store';
import { fmtMonth } from '@/lib/taxyear';
import { useToday } from '@/lib/clock';
import { F, NUM, themed } from '@/theme';

export default function Entries() {
  const d = useData();
  const st = useSt();
  const t = useToday(); // re-checked at midnight and on return to the app
  const businesses = activeBusinesses(d);
  const names = choiceNames(d.businesses);
  const [chosen, setFilter] = useState<string | null>(null);
  const many = d.businesses.length > 1;
  // Re-checked on every draw (rule 41j): a restore can remove the chosen source, and with one source the chips are hidden,
  // so a stale filter would leave an empty list with no way to clear it.
  const filter = many && chosen && businesses.some(b => b.id === chosen) ? chosen : null;

  const sections = useMemo(() => {
    const out: { title: string; inP: number; outP: number; data: Entry[] }[] = [];
    for (const e of d.entries) {
      if (filter && e.businessId !== filter) continue;
      const m = fmtMonth(e.date.slice(0, 8) + '01');
      let s = out[out.length - 1];
      if (!s || s.title !== m) { s = { title: m, inP: 0, outP: 0, data: [] }; out.push(s); }
      s.data.push(e);
      if (e.flow === 'in') s.inP += e.amount; else s.outP += e.amount;
    }
    return out;
  }, [d.entries, filter]);

  return (
    <SafeAreaView style={st.screen} edges={['top', 'left', 'right']}>
      <SectionList
        sections={sections}
        keyExtractor={e => e.id}
        contentContainerStyle={st.list}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 4 }}>
            <Title>Entries</Title>
            <SaveWarning />
            <Notices />
            {many ? (
              <Chips>
                <Chip label="All" on={!filter} onPress={() => setFilter(null)} />
                {businesses.map(b => <Chip key={b.id} label={names.get(b.id) ?? b.name} on={filter === b.id} onPress={() => setFilter(b.id)} />)}
              </Chips>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={st.month}>
            <Text style={st.monthTitle} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>{section.title}</Text>
            <Text style={st.monthSum}>+{fmtMoney(section.inP)} in · −{fmtMoney(section.outP)} out</Text>
          </View>
        )}
        renderItem={({ item }) => (
          <EntryRow e={item} today={t} business={d.businesses.find(b => b.id === item.businessId)} showBusiness={many && !filter} />
        )}
        ListEmptyComponent={<Muted>No entries yet. Use “Add money in or out” on the Quarter tab.</Muted>}
      />
    </SafeAreaView>
  );
}

const useSt = themed(c => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  list: { padding: 16, paddingBottom: 120, maxWidth: 640, width: '100%', alignSelf: 'center' },
  month: { marginTop: 20, gap: 2, paddingBottom: 4 },
  monthTitle: { fontFamily: F.serif, fontSize: 21, lineHeight: 27, fontWeight: '600', color: c.text },
  monthSum: { fontFamily: F.sans, fontSize: 14, lineHeight: 19, color: c.muted, ...NUM },
}));
