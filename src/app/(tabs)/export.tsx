// Getting the figures out: the Quarter pack per income source (for the MTD update), every entry, and the backup file.
// Exporting is always free and never locked; only the year-end PDF is part of Pro.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { notify } from '@/components/confirm';
import { saveBackup } from '@/components/save-backup';
import { Body, Button, Card, Chip, Chips, H2, Muted, Screen, Title } from '@/components/ui';
import { shareYearEnd } from '@/lib/files';
import { KIND_NAME } from '@/lib/categories';
import { allEntries, packGroups, quarterPack } from '@/lib/csv';
import { ledger, taxYearsWithData, totals } from '@/lib/model';
import { NEEDS_PRO, usePro } from '@/lib/pro';
import { shareText } from '@/lib/share';
import { afterPackShared } from '@/lib/rate';
import { getData, setSetting, useData } from '@/lib/store';
import { exportYear, taxYearLabel, taxYearRange } from '@/lib/taxyear';
import { useToday } from '@/lib/clock';

const safe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'business';

export default function Export() {
  const d = useData();
  const t = useToday(); // re-checked at midnight and on return to the app
  const { pro } = usePro();
  const all = ledger(d);
  const years = taxYearsWithData(all, t);
  // Until the last update of a tax year is sent (up to 7 May), that year is the one most people are here for.
  // QA M7: until a year is picked by hand, the year follows the day (8 May moves it on even with the screen left open).
  const [chosen, setYear] = useState<number | null>(null);
  // Re-checked on every draw (rule 41j): after a restore the chosen year may hold nothing, and with one year the chips are hidden.
  const year = chosen !== null && years.includes(chosen) ? chosen : exportYear(t);
  const label = taxYearLabel(year);
  const yr = taxYearRange(year);

  const share = async (text: string, name: string, pack = false) => {
    let shared: boolean;
    try { shared = await shareText(text, name, 'text/csv'); } catch (e) { notify("Couldn't create the file", (e as Error).message); return; }
    // Apple's rating prompt after the 1st and 3rd quarter pack (src/lib/rate.ts), counted only when the share sheet says
    // the pack went somewhere: a cancelled sheet counts nothing (rule 43r).
    if (pack && shared) void afterPackShared(getData().settings.packsShared, n => { try { setSetting('packsShared', n); return true; } catch { return false; } });
  };

  const yearEnd = async (bs: Parameters<typeof shareYearEnd>[0]) => {
    if (!pro) { notify('Quarterbook Pro', NEEDS_PRO.pdf); router.push('/pro'); return; }
    try { await shareYearEnd(bs, year, t); } catch (e) { notify("Couldn't make the PDF", (e as Error).message); }
  };

  return (
    <Screen>
      <Title>Export</Title>
      {years.length > 1 ? (
        <Chips>{years.map(y => <Chip key={y} label={taxYearLabel(y)} on={y === year} onPress={() => setYear(y)} />)}</Chips>
      ) : <Muted>Tax year {label}</Muted>}

      {packGroups(d, year).map(bs => {
        const n = totals(all, yr.start, yr.end, bs.map(b => b.id)).count;
        const property = bs[0].kind === 'property';
        const name = property ? 'UK property' : bs[0].name;
        return (
          <Card key={bs[0].id}>
            <H2>{name}</H2>
            <Muted>{property ? bs.map(b => b.name).join(', ') : KIND_NAME.self}{bs.every(b => b.archived) ? ' · not in use' : ''} · {n} {n === 1 ? 'entry' : 'entries'} in {label}</Muted>
            {property ? <Muted>HMRC counts all your UK lets as one property business, so they share one update.</Muted> : null}
            <Button label="Share quarter pack" onPress={() => share(quarterPack(getData(), bs, year), `${safe(name)}-quarter-pack-${label}.csv`, true)}
              hint="A spreadsheet with each HMRC category Quarterbook records, quarter by quarter and year to date" />
            <Muted>For your quarterly update: each HMRC category Quarterbook records, quarter by quarter and year to date.</Muted>
            {/* QA re-read H1: HMRC's property update also has a field Quarterbook doesn't record, so it is named here. */}
            {property ? (
              <Muted>
                Not in the pack: residential finance costs brought forward (mortgage interest from earlier years that hasn&apos;t
                had its tax reduction yet). If you have any, add them in your bridging software.
              </Muted>
            ) : null}
            <Button label={pro ? 'Share year-end PDF' : 'Year-end PDF (Pro)'} kind="quiet" onPress={() => void yearEnd(bs)}
              hint="A printable summary of the tax year: totals by HMRC box, mileage and every entry" />
          </Card>
        );
      })}

      <Card>
        <H2>How to send your quarterly update</H2>
        <Body>1. Share the quarter pack to Files, email or your computer.</Body>
        <Body>2. Open it in bridging software, which sends spreadsheet figures to HMRC. GOV.UK lists the recognised ones; some are free.</Body>
        <Body>3. Send the “to date” figures for the quarter you are reporting. Updates add up from 6 April, in HMRC&apos;s standard quarters (not calendar quarters).</Body>
        <Muted>Quarterbook keeps your records; it doesn&apos;t send anything to HMRC itself. Check the figures before you send them.</Muted>
      </Card>

      <View style={{ gap: 10 }}>
        <H2>Everything</H2>
        <Button label={`Share all entries for ${label}`} kind="quiet" onPress={() => share(allEntries(getData(), year), `quarterbook-entries-${label}.csv`)}
          hint="One row per entry, for an accountant or your own spreadsheet" />
        <Muted>One row per entry, for an accountant or your own spreadsheet.</Muted>
        <Button label="Save a backup" kind="quiet" onPress={async () => {
          await saveBackup(t);
        }} hint="Everything in Quarterbook as one file you can restore from Settings" />
        <Muted>Everything in Quarterbook as one file, to restore from Settings on this or a new phone. Quarterbook keeps no copy on any server, so save one to Files or iCloud Drive now and then.</Muted>
      </View>
    </Screen>
  );
}
