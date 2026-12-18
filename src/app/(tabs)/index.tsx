// Home: where this quarter stands, when the next HMRC update is due, and the latest entries.
import { Redirect, router } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EntryRow } from '@/components/entry-row';
import { Notices } from '@/components/notices';
import { Body, Button, Card, H2, MoneyLine, Muted, Screen, useBigText } from '@/components/ui';
import { KIND_NAME } from '@/lib/categories';
import { fmtMoney } from '@/lib/money';
import { homeFigures } from '@/lib/model';
import { activeBusinesses, useData } from '@/lib/store';
import { daysBetween, fmtDate, fmtRange, inDays, nextUpdate, taxYearLabel } from '@/lib/taxyear';
import { useToday } from '@/lib/clock';
import { F, NUM, themed, useC } from '@/theme';

export default function Quarter() {
  const d = useData();
  const st = useSt();
  const c = useC();
  const big = useBigText();
  const t = useToday(); // re-checked at midnight and on return to the app
  // The iPhone's tab bar floats over the bottom of the screen: without this lift it covers the main button, and a
  // tap on the button's middle opens a tab instead (found by the robot run). 49 is the tab bar's own height.
  const insets = useSafeAreaInsets();
  const lift = Platform.OS === 'ios' ? insets.bottom + 49 : 0;
  if (!d.settings.onboarded || d.businesses.length === 0) return <Redirect href="/welcome" />;

  const businesses = activeBusinesses(d);
  const { year, q, cards, aside } = homeFigures(d, t); // one date window for every figure: this tax year up to today
  const next = nextUpdate(t);
  const days = daysBetween(t, next.due);
  const recent = d.entries.slice(0, 5);

  return (
    <Screen footer={<View style={[st.footer, lift > 0 && { paddingBottom: 12 + lift }]}><Button label="Add money in or out" big onPress={() => router.push('/add')} /></View>}>
      <View style={[st.top, big && { flexDirection: 'column', alignItems: 'flex-start' }]}>
        {/* Two short lines: as one it wrapped mid-date beside the Settings link. */}
        <View style={{ flexShrink: 1 }}>
          <Muted>Tax year {taxYearLabel(year)}</Muted>
          <Muted>Quarter {q.n}, {fmtRange(q.start, q.end)}</Muted>
        </View>
        <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings" hitSlop={12}>
          <Text style={st.link}>Settings</Text>
        </Pressable>
      </View>
      <Notices />

      <Card>
        <Muted>Next HMRC update</Muted>
        <Text style={st.big} maxFontSizeMultiplier={1.6}>Due {fmtDate(next.due)}</Text>
        <Body>
          Quarter {next.n}, figures to {fmtDate(next.end)} · <Text style={days < 0 ? { color: c.danger, fontWeight: '600' } : null}>{inDays(days)}</Text>
        </Body>
        {next.end < t ? <Muted>That quarter has ended. Your figures are ready in Export.</Muted> : null}
      </Card>

      {cards.map(({ business: b, retired, year: y, quarter: qt }) => {
        return (
          <Card key={b.id}>
            <View style={{ gap: 0 }}>
              <H2>{b.name}</H2>
              <Muted>{KIND_NAME[b.kind]}{retired ? ' · not in use' : ''}</Muted>
            </View>
            <Text style={st.section}>This tax year so far</Text>
            <MoneyLine label="Money in" pence={y.in} sign="in" />
            <MoneyLine label="Money out" pence={y.out} sign="out" />
            <View style={st.rule} />
            <MoneyLine label={y.profit < 0 ? 'Loss' : 'Profit'} pence={Math.abs(y.profit)} strong />
            <Muted>This quarter: {'+' + fmtMoney(qt.in)} in, {'−' + fmtMoney(qt.out)} out, {qt.profit < 0 ? 'loss' : 'profit'} {fmtMoney(Math.abs(qt.profit))}</Muted>
            {y.credit ? <Muted>Mortgage interest of {fmtMoney(y.credit)} is kept separately: it is not taken off profit, but usually earns a tax reduction at the basic rate of tax (HMRC applies limits).</Muted> : null}
            {y.disallowed ? <Muted>Client entertaining of {fmtMoney(y.disallowed)} is recorded but doesn't reduce your profit.</Muted> : null}
          </Card>
        );
      })}

      <Card>
        <MoneyLine label={`Set aside (${d.settings.setAsidePct}% of profit)`} pence={aside} strong />
        <Muted>A rough guide to help you save, not tax advice.</Muted>
      </Card>

      <View style={st.recentHead}>
        <H2>Latest entries</H2>
        {d.entries.length > 5 ? (
          <Pressable onPress={() => router.navigate('/entries')} accessibilityRole="button" hitSlop={12}><Text style={st.link}>See all</Text></Pressable>
        ) : null}
      </View>
      {recent.length ? (
        <View>{recent.map(e => <EntryRow key={e.id} e={e} today={t} business={d.businesses.find(b => b.id === e.businessId)} showBusiness={businesses.length > 1} />)}</View>
      ) : (
        <Muted>Nothing yet. Add your first sale or cost; it takes a few seconds.</Muted>
      )}
    </Screen>
  );
}

const useSt = themed(c => StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 8 },
  link: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, fontWeight: '600', color: c.link },
  big: { fontFamily: F.sans, fontSize: 28, lineHeight: 35, fontWeight: '700', color: c.text, ...NUM },
  section: { fontFamily: F.sans, fontSize: 13, lineHeight: 18, fontWeight: '700', color: c.muted, letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 4 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginVertical: 2 },
  recentHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  footer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, backgroundColor: c.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
}));
