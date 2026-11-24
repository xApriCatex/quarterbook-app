// Mileage log (Pro): business journeys claimed at HMRC's flat rate per mile. Logging a new trip needs Pro; trips already
// in the book are always shown, counted, changed and deleted, with or without Pro.
import { router } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { attempt } from '@/components/attempt';
import { confirm } from '@/components/confirm';
import { DateField } from '@/components/date-field';
import { Body, Button, Card, Chip, Chips, Field, H2, Muted, Screen, Segmented } from '@/components/ui';
import { useToday } from '@/lib/clock';
import { CAR_RATE_AFTER, carRate, FLAT_RATE_FROM, flatRateAllowed, fmtMiles, milesToTenths, MOTORCYCLE_RATE, THRESHOLD_MILES, tripClaims, VEHICLE_NAME } from '@/lib/mileage';
import type { Business, Trip, Vehicle } from '@/lib/model';
import { fmtMoney } from '@/lib/money';
import { NEEDS_PRO, usePro } from '@/lib/pro';
import { activeBusinesses, removeTrip, saveTrip, useData } from '@/lib/store';
import { fmtDate, taxYearLabel, taxYearOf, today } from '@/lib/taxyear';

export default function Mileage() {
  const d = useData();
  const t = useToday();
  const { pro } = usePro();
  const active = activeBusinesses(d);
  const [editing, setEditing] = useState<Trip | null>(null);
  const [date, setDate] = useState(t);
  const [miles, setMiles] = useState('');
  const [vehicle, setVehicle] = useState<Vehicle>('car');
  const [purpose, setPurpose] = useState('');
  const [bizId, setBizId] = useState<string | null>(null);
  const biz = d.businesses.find(b => b.id === (bizId ?? editing?.businessId)) ?? active[0];
  const tenths = milesToTenths(miles);
  const canLog = pro || !!editing;
  const year = taxYearOf(date);

  // Read at the moment it is needed (after a confirm box, say), not as it was when the button was drawn.
  const editingNow = useRef<Trip | null>(null);
  useEffect(() => { editingNow.current = editing; }, [editing]);

  const clear = () => { setEditing(null); setMiles(''); setPurpose(''); setDate(t); setBizId(null); };
  const startEdit = useCallback((trip: Trip) => {
    setEditing(trip); setDate(trip.date); setMiles(String(trip.tenths / 10)); setVehicle(trip.vehicle); setPurpose(trip.purpose); setBizId(trip.businessId);
  }, []);
  const save = () => {
    if (!biz || !tenths) return;
    if (attempt(() => saveTrip({ businessId: biz.id, date, tenths, vehicle, purpose }, editing?.id))) clear();
  };
  const del = useCallback(async (trip: Trip) => {
    if (await confirm('Delete this trip?', `${fmtMiles(trip.tenths)} on ${fmtDate(trip.date)}.`, 'Delete')) {
      // QA M10: a delete that failed keeps the trip, so the changes typed into it stay open too.
      if (attempt(() => removeTrip(trip.id, trip.updatedAt)) && editingNow.current?.id === trip.id) {
        setEditing(null); setMiles(''); setPurpose(''); setDate(today()); setBizId(null);
      }
    }
  }, []);

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Muted>
        HMRC's flat rate for business journeys: {carRate(year)}p a mile for a car or van for the first {THRESHOLD_MILES.toLocaleString('en-GB')} miles
        of the tax year, then {CAR_RATE_AFTER}p; {MOTORCYCLE_RATE}p for a motorcycle. The claim goes into your travel costs automatically. If you
        claim mileage for a vehicle, don't also add its fuel, insurance or repairs as expenses.
      </Muted>
      {biz && !flatRateAllowed(biz.kind, year) ? (
        <Muted>
          {biz.kind === 'property' ? 'Landlords' : 'Trades'} could only use the flat rate from the {taxYearLabel(FLAT_RATE_FROM[biz.kind])} tax year,
          so a trip before that is kept here but claims nothing. For those years, add the vehicle's real business running costs as expenses instead.
        </Muted>
      ) : null}

      <Card>
        <H2>{editing ? 'Change trip' : 'Log a trip'}</H2>
        {canLog ? (
          <>
            {active.length > 1 || (editing && !active.some(b => b.id === editing.businessId)) ? (
              <Chips>
                {d.businesses.filter(b => !b.archived || b.id === editing?.businessId).map(b => (
                  <Chip key={b.id} label={b.name} on={biz?.id === b.id} onPress={() => setBizId(b.id)} />
                ))}
              </Chips>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <Body>Date</Body>
              <DateField value={date} onChange={setDate} max={t} label="Date of the trip" />
            </View>
            <Field placeholder="Miles, e.g. 12.5" value={miles} onChangeText={setMiles} keyboardType="decimal-pad" accessibilityLabel="Business miles" />
            {miles && !tenths ? <Muted>Type the miles as a number with at most one decimal place, like 12 or 12.5.</Muted> : null}
            <Segmented options={[['car', VEHICLE_NAME.car], ['motorcycle', VEHICLE_NAME.motorcycle]]} value={vehicle} onChange={setVehicle} />
            <Field placeholder="Where and why (optional), e.g. client visit" value={purpose} onChangeText={setPurpose} accessibilityLabel="Purpose of the trip" />
            <Button label={editing ? 'Save changes' : tenths ? `Log ${fmtMiles(tenths)}` : 'Type the miles to log'} disabled={!tenths || !biz} onPress={save} />
            {editing ? <Button label="Cancel" kind="quiet" onPress={clear} /> : null}
          </>
        ) : (
          <>
            <Body>{NEEDS_PRO.trip}</Body>
            <Button label="See Quarterbook Pro" onPress={() => router.push('/pro')} />
          </>
        )}
      </Card>

      <TripHistory trips={d.trips} businesses={d.businesses} onChange={startEdit} onDelete={del} />
    </Screen>
  );
}

/**
 * Every trip, by tax year, newest first. QA M5: kept apart and memoised, so typing into the trip being logged redraws only the
 * editor, never thousands of rows of history; it redraws only when the trips or sources themselves change.
 */
const TripHistory = memo(function TripHistory({ trips, businesses, onChange, onDelete }: {
  trips: Trip[]; businesses: Business[]; onChange: (trip: Trip) => void; onDelete: (trip: Trip) => Promise<void>;
}) {
  const claims = useMemo(() => tripClaims(trips, businesses), [trips, businesses]);
  const byYear = useMemo(() => {
    const years = new Map<number, { tenths: number; pence: number; list: Trip[] }>();
    for (const trip of trips) {
      const y = taxYearOf(trip.date);
      const tot = years.get(y) ?? { tenths: 0, pence: 0, list: [] };
      tot.tenths += trip.tenths; tot.pence += claims.get(trip.id) ?? 0; tot.list.push(trip);
      years.set(y, tot);
    }
    return [...years.entries()].sort((a, b) => b[0] - a[0]);
  }, [trips, claims]);
  const name = useMemo(() => new Map(businesses.map(b => [b.id, b.name])), [businesses]);
  if (!trips.length) return <Muted>No trips logged yet.</Muted>;
  return byYear.map(([y, tot]) => (
    <Card key={y}>
      <H2>{taxYearLabel(y)}</H2>
      <Body>{fmtMiles(tot.tenths)} · {fmtMoney(tot.pence)} claimed</Body>
      {tot.list.map(trip => (
        <View key={trip.id} style={{ gap: 6, paddingTop: 8 }}>
          <Body>{fmtDate(trip.date)} · {fmtMiles(trip.tenths)} · {fmtMoney(claims.get(trip.id) ?? 0)}</Body>
          <Muted>{[name.get(trip.businessId), VEHICLE_NAME[trip.vehicle], trip.purpose].filter(Boolean).join(' · ')}</Muted>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Button label="Change" kind="quiet" onPress={() => onChange(trip)} />
            <Button label="Delete" kind="quiet" onPress={() => void onDelete(trip)} />
          </View>
        </View>
      ))}
    </Card>
  ));
});
