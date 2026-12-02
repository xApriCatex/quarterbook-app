// Add or change one entry. Amount first on a big number pad; everything else has a sensible default or is remembered.
// A repeat item is three taps: a recent item, the amount, Save.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { attempt } from '@/components/attempt';
import { LockCover } from '@/components/lock-gate';
import { confirm, notify } from '@/components/confirm';
import { DateField } from '@/components/date-field';
import { Keypad } from '@/components/keypad';
import { SaveWarning } from '@/components/notices';
import { ReceiptViewer } from '@/components/receipt-viewer';
import { Button, Chip, Chips, Field, HEADING_MAX, Muted, Segmented, tap, useBigText } from '@/components/ui';
import { type Category, category, categoriesFor, defaultCategory, type Flow } from '@/lib/categories';
import { fmtSigned, padDisplay, penceToText, press, textToPence } from '@/lib/money';
import { choiceNames, type Entry, MAX_RECEIPTS, recents, rememberedCategory } from '@/lib/model';
import { isPro, NEEDS_PRO, usePro } from '@/lib/pro';
import { discardReceipts, keepReceipts, pickReceipt, receiptUri, release } from '@/lib/receipts';
import { activeBusinesses, beginPendingSave, CHANGED_SINCE, getData, removeEntry, saveEntry, setFlash, useData } from '@/lib/store';
import { addDays, fmtWeekday } from '@/lib/taxyear';
import { useToday } from '@/lib/clock';
import { F, NUM, themed, useC } from '@/theme';

// iOS shows this screen in a window of its own, above the app lock's cover: it draws the cover itself (rule 42x).
export default function AddScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Add />
      <LockCover />
    </View>
  );
}

function Add() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const d = useData();
  const st = useSt();
  const c = useC();
  const big = useBigText();
  const t = useToday(); // re-checked at midnight and on return to the app
  const editing = id ? d.entries.find(e => e.id === id) : undefined;
  // A link to an entry that isn't there (an old link, a typo) says so, instead of opening a blank "New entry". Rule 43p:
  // if the records arrive after the screen opened (a read retried), the entry is shown once it is there.
  const [seenId, setSeenId] = useState(editing?.id ?? null);
  const missing = !!id && !editing && !seenId;
  const businesses = activeBusinesses(d);
  const startBiz = editing?.businessId ?? (businesses.find(b => b.id === d.settings.lastBusinessId) ?? businesses[0])?.id;

  const [flow, setFlow] = useState<Flow>(editing?.flow ?? 'out');
  const [amount, setAmount] = useState(editing ? penceToText(editing.amount) : '');
  const [businessId, setBusinessId] = useState<string>(startBiz ?? '');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [cat, setCat] = useState<string | null>(editing?.category ?? null);
  const [catChosen, setCatChosen] = useState(!!editing); // picked by hand: don't let the description overwrite it
  const [date, setDate] = useState(editing?.date ?? t);
  const [note, setNote] = useState(editing?.note ?? '');
  const [picking, setPicking] = useState(false);
  const [saveAfterPick, setSaveAfterPick] = useState(false);
  const [typing, setTyping] = useState(false);
  const [otherDate, setOtherDate] = useState(!!editing && editing.date !== t && editing.date !== addDays(t, -1));
  // Receipt photos: `kept` are already in the app's folder; `picked` wait in the cache until Save copies them in.
  const [kept, setKept] = useState<string[]>(editing?.receipts ?? []);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  // QA H7: the screen was left (Cancel, or swiped away) while a save was copying photos: that save is dropped, not finished.
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; }; }, []);
  // QA re-read R9: the screen always really leaves, even when it was opened directly with nothing behind it to go back to.
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const [viewing, setViewing] = useState<{ uri: string; number: number } | null>(null);
  const { pro } = usePro();
  const photoCount = kept.length + picked.length;

  // Rule 43p: the entry turned up after the screen opened (the editor wasn't showing, so nothing was typed): fill it in once.
  if (editing && seenId !== editing.id) {
    setSeenId(editing.id);
    setFlow(editing.flow); setAmount(penceToText(editing.amount)); setBusinessId(editing.businessId); setTitle(editing.title);
    setCat(editing.category); setCatChosen(true); setDate(editing.date); setNote(editing.note);
    setOtherDate(editing.date !== t && editing.date !== addDays(t, -1)); setKept(editing.receipts ?? []);
  }
  // A new entry opened before any income source was there: the source picked by default once they arrive.
  if (!businessId && startBiz) setBusinessId(startBiz);

  const biz = d.businesses.find(b => b.id === businessId) ?? businesses[0];
  const kind = biz?.kind ?? 'self';
  const suggestions = editing ? [] : recents(d.entries.filter(e => e.flow === flow), 6, new Set(businesses.map(b => b.id)));
  const names = choiceNames(d.businesses);
  // Rule 43cx: the same description saved for two sources shows which source each one fills in.
  const twin = (s: (typeof suggestions)[number]) => suggestions.some(o => o !== s && o.title.toLowerCase() === s.title.toLowerCase());

  // The category shown: picked by hand, else remembered from the description, else the obvious one for money in.
  const remembered = rememberedCategory(d.entries, d.businesses, title, businessId, flow);
  const effective = cat && category(cat)?.kind === kind && category(cat)?.flow === flow ? cat
    : remembered ?? (flow === 'in' ? defaultCategory(kind, 'in') : null);
  const pence = textToPence(amount);

  const changeFlow = (f: Flow) => { setFlow(f); if (!catChosen || category(cat ?? '')?.flow !== f) { setCat(null); setCatChosen(false); } };
  const changeBiz = (bid: string) => {
    setBusinessId(bid);
    if (category(cat ?? '')?.kind !== d.businesses.find(b => b.id === bid)?.kind) { setCat(null); setCatChosen(false); }
  };
  const pickSuggestion = (s: (typeof suggestions)[number]) => {
    setBusinessId(s.businessId); setTitle(s.title); setCat(s.category); setCatChosen(true);
  };

  const save = async (chosen = effective) => {
    if (!biz || !pence || saving) return;
    if (!chosen) { setSaveAfterPick(true); setPicking(true); return; }
    setSaving(true);
    let names: string[] = [];
    const finished = beginPendingSave();
    try {
      try { names = await keepReceipts(picked); } catch (err) {
        if (!left.current) notify("Couldn't save", (err as Error).message); // no alert over the screen the person went back to
        return;
      }
      if (left.current) { discardReceipts(names); return; }
      const current = getData();
      if (!current.businesses.includes(biz) || (editing && !current.entries.includes(editing))) {
        discardReceipts(names);
        notify("Couldn't save", CHANGED_SINCE);
        return;
      }
      let e: Entry | undefined;
      const receipts = [...kept, ...names];
      if (!attempt(() => { e = saveEntry({ businessId: biz.id, flow, amount: pence, date, category: chosen, title: title.trim(), note: note.trim(), receipts }, editing?.id); }) || !e) {
        discardReceipts(names);
        return;
      }
      setFlash(`${editing ? 'Changed' : 'Saved'} ${fmtSigned(e.amount, e.flow)} · ${category(e.category)?.name ?? ''}`);
      leave();
    } finally {
      release(names);
      finished();
      setSaving(false);
    }
  };

  const addPhoto = async (from: 'camera' | 'library') => {
    if (!isPro()) { notify('Quarterbook Pro', NEEDS_PRO.receipt); router.push('/pro'); return; }
    try {
      const uri = await pickReceipt(from, () => !left.current && isPro());
      if (uri && !left.current && isPro()) setPicked(p => [...p, uri]);
    } catch (err) { if (!left.current) notify("Couldn't add the photo", (err as Error).message); }
  };

  const del = async () => {
    if (!editing) return;
    if (await confirm('Delete this entry?', `${fmtSigned(editing.amount, editing.flow)} on ${fmtWeekday(editing.date)}. You can undo straight after.`, 'Delete')) {
      if (attempt(() => removeEntry(editing.id, editing), "Couldn't delete")) leave();
    }
  };

  if (missing || !biz || (id && !editing)) {
    return (
      <SafeAreaView style={st.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={{ padding: 24, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
          <SaveWarning />
          <Text style={st.headTitle} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>{id ? 'Entry not found' : 'No income source'}</Text>
          <Muted>{id ? "That entry isn't in Quarterbook. It may have been deleted, or the link is out of date." : 'Set up an income source before adding an entry.'}</Muted>
          <Button label="Back" onPress={leave} />
        </View>
      </SafeAreaView>
    );
  }

  const catName = effective ? category(effective)!.name : 'Choose a category';
  const usedBefore = [...new Set(d.entries.filter(e => e.businessId === businessId && e.flow === flow).map(e => e.category))]
    .slice(0, 3).map(code => category(code)).filter((x): x is Category => x !== undefined && x.kind === kind);

  if (picking) {
    return (
      <SafeAreaView style={st.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={st.head}>
          <Pressable onPress={() => { setPicking(false); setSaveAfterPick(false); }} accessibilityRole="button" hitSlop={12}><Text style={st.headLink}>Back</Text></Pressable>
          {big ? <View style={{ flex: 1 }} /> : <Text style={st.headTitle} maxFontSizeMultiplier={HEADING_MAX}>{flow === 'in' ? 'What came in?' : 'What was it for?'}</Text>}
          <View style={{ width: 44 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 40 }}>
          <SaveWarning />
          {usedBefore.length ? <Muted>Used before</Muted> : null}
          {[...usedBefore, ...(usedBefore.length ? [null] : []), ...categoriesFor(kind, flow)].map((x, i) => x === null ? <Muted key="all" style={{ marginTop: 8 }}>All categories</Muted> : (
            <Pressable key={x.code + i} accessibilityRole="radio" accessibilityState={{ selected: x.code === effective }} aria-checked={x.code === effective} accessibilityLabel={`${x.name}. ${x.hint}`}
              onPress={() => {
                tap(); setCat(x.code); setCatChosen(true); setPicking(false);
                if (saveAfterPick) void save(x.code);
              }}
              style={({ pressed }) => [st.catRow, x.code === effective && st.catOn, pressed && { backgroundColor: c.cardHigh }]}>
              <Text style={st.catName}>{x.name}</Text>
              <Text style={st.catHint}>{x.hint}</Text>
            </Pressable>
          ))}
          <Muted style={{ marginTop: 8 }}>These are HMRC&apos;s own categories, so your totals match the boxes on the tax return.</Muted>
        </ScrollView>
      </SafeAreaView>
    );
  }


  return (
    <SafeAreaView style={st.screen} edges={['top', 'left', 'right', 'bottom']}>
      <View style={st.head}>
        <Pressable onPress={() => { left.current = true; leave(); }} accessibilityRole="button" hitSlop={12}><Text style={st.headLink}>Cancel</Text></Pressable>
        {big ? <View style={{ flex: 1 }} /> : <Text style={st.headTitle} maxFontSizeMultiplier={HEADING_MAX}>{editing ? 'Change entry' : 'New entry'}</Text>}
        {editing ? (
          <Pressable onPress={del} accessibilityRole="button" accessibilityLabel="Delete entry" hitSlop={12}><Text style={[st.headLink, { color: c.danger }]}>Delete</Text></Pressable>
        ) : <View style={{ width: 52 }} />}
      </View>

      <ScrollView contentContainerStyle={st.body} keyboardShouldPersistTaps="handled">
        <SaveWarning />
        <Segmented options={[['out', 'Money out'], ['in', 'Money in']]} value={flow} onChange={changeFlow} />
        <Text style={[st.amount, flow === 'in' && { color: c.income }]} accessibilityLabel={`Amount ${padDisplay(amount)}`}
          maxFontSizeMultiplier={1.3} adjustsFontSizeToFit numberOfLines={1}>
          {flow === 'in' ? '+' : '−'}{padDisplay(amount)}
        </Text>

        {suggestions.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
            {suggestions.map(s => (
              <Chip key={`${s.businessId}|${s.flow}|${s.title}`} label={twin(s) ? `${s.title} · ${names.get(s.businessId) ?? ''}` : s.title} on={false} onPress={() => pickSuggestion(s)}
                hint={`Fills in ${category(s.category)?.name}${businesses.length > 1 ? ', ' + d.businesses.find(b => b.id === s.businessId)?.name : ''}`} />
            ))}
          </ScrollView>
        ) : null}

        <Field placeholder={flow === 'in' ? 'Who paid? e.g. Mrs Patel, Uber' : 'What was it? e.g. Screwfix, phone bill'} value={title}
          onChangeText={v => setTitle(v)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} returnKeyType="done"
          onSubmitEditing={() => Keyboard.dismiss()} accessibilityLabel="Description" />

        <Pressable onPress={() => { Keyboard.dismiss(); setSaveAfterPick(false); setPicking(true); }} accessibilityRole="button" accessibilityLabel={`Category: ${catName}`}
          accessibilityHint="Opens the list of categories" style={({ pressed }) => [st.pick, pressed && { backgroundColor: c.cardHigh }]}>
          <Muted>Category</Muted>
          <Text style={[st.pickValue, !effective && { color: c.link }]}>{catName} ›</Text>
        </Pressable>

        {businesses.length > 1 ? (
          <View style={{ gap: 6 }}>
            <Muted>Income source</Muted>
            <Chips>{businesses.map(b => <Chip key={b.id} label={names.get(b.id) ?? b.name} on={b.id === businessId} onPress={() => changeBiz(b.id)} />)}</Chips>
          </View>
        ) : null}

        <View style={{ gap: 6 }}>
          <Muted>Date</Muted>
          <View style={[st.dates, big && { flexDirection: 'column', alignItems: 'flex-start' }]}>
            <Chips>
              <Chip label="Today" on={!otherDate && date === t} onPress={() => { setDate(t); setOtherDate(false); }} />
              <Chip label="Yesterday" on={!otherDate && date === addDays(t, -1)} onPress={() => { setDate(addDays(t, -1)); setOtherDate(false); }} />
              <Chip label="Other date" on={otherDate} onPress={() => setOtherDate(true)} />
            </Chips>
            {otherDate ? <DateField value={date} onChange={setDate} max={t} label="Date of the entry" /> : null}
          </View>
        </View>

        {editing ? <Field placeholder="Note (optional)" value={note} onChangeText={setNote} multiline accessibilityLabel="Note" /> : null}

        <View style={{ gap: 6 }}>
          <Muted>Receipt photos</Muted>
          {photoCount ? (
            <View style={st.photos}>
              {[...kept.map(n => ({ key: n, uri: receiptUri(n), drop: () => setKept(k => k.filter(x => x !== n)) })),
                ...picked.map((u, i) => ({ key: `new${i}`, uri: u, drop: () => setPicked(p => p.filter(x => x !== u)) }))].map((ph, i) => (
                <View key={ph.key} style={{ gap: 4, alignItems: 'center' }}>
                  <Pressable onPress={() => setViewing({ uri: ph.uri, number: i + 1 })} accessibilityRole="imagebutton"
                    accessibilityLabel={`Receipt photo ${i + 1}`} accessibilityHint="Opens it full size, to zoom in">
                    <Image source={{ uri: ph.uri }} style={st.photo} />
                  </Pressable>
                  <Pressable onPress={ph.drop} accessibilityRole="button" accessibilityLabel={`Remove receipt photo ${i + 1}`} hitSlop={8}>
                    <Text style={[st.headLink, { fontSize: 15, color: c.danger }]}>Remove</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          {photoCount < MAX_RECEIPTS ? (
            pro ? (
              <View style={[st.dates, big && { flexDirection: 'column', alignItems: 'stretch' }]}>
                <Button label="Take a photo" kind="quiet" onPress={() => void addPhoto('camera')} hint="Opens the camera to photograph a receipt" />
                <Button label="Choose a photo" kind="quiet" onPress={() => void addPhoto('library')} hint="Opens your photos to pick a receipt" />
              </View>
            ) : (
              <Button label="Add a receipt photo (Pro)" kind="quiet" onPress={() => void addPhoto('library')} hint="Receipt photos are part of Quarterbook Pro" />
            )
          ) : <Muted>Up to {MAX_RECEIPTS} photos on one entry.</Muted>}
          {photoCount ? <Muted>Photos are kept inside Quarterbook and go into your backups. Removing one here takes effect when you save.</Muted> : null}
        </View>
      </ScrollView>
      <ReceiptViewer uri={viewing?.uri ?? null} number={viewing?.number ?? 1} onClose={() => setViewing(null)} />

      <View style={st.bottom}>
        {!typing ? <Keypad onKey={k => setAmount(a => press(a, k))} /> : null}
        <Button label={!pence ? 'Type an amount' : effective ? (editing ? 'Save changes' : 'Save') : 'Choose a category'} big disabled={!pence || saving} onPress={() => void save()}
          hint={effective ? `Saves ${fmtSigned(pence, flow)} to ${catName}` : 'Opens the list of categories first'} />
      </View>
    </SafeAreaView>
  );
}


const useSt = themed(c => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  headLink: { fontFamily: F.sans, fontSize: 17, lineHeight: 22, color: c.link, fontWeight: '600' },
  headTitle: { fontFamily: F.serif, fontSize: 19, lineHeight: 24, fontWeight: '600', color: c.text, flexShrink: 1, textAlign: 'center' },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 14, maxWidth: 640, width: '100%', alignSelf: 'center' },
  amount: { fontFamily: F.sans, fontSize: 50, lineHeight: 60, fontWeight: '600', color: c.text, textAlign: 'center', marginVertical: 4, ...NUM },
  pick: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, gap: 2 },
  pickValue: { fontFamily: F.sans, fontSize: 17, lineHeight: 23, color: c.text, fontWeight: '600' },
  dates: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  photos: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  photo: { width: 72, height: 96, borderRadius: 8, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
  bottom: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line,
    backgroundColor: c.bg, maxWidth: 640, width: '100%', alignSelf: 'center' },
  catRow: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, gap: 2 },
  catOn: { borderColor: c.accent, borderWidth: 2 },
  catName: { fontFamily: F.sans, fontSize: 17, lineHeight: 23, fontWeight: '600', color: c.text },
  catHint: { fontFamily: F.sans, fontSize: 14, lineHeight: 19, color: c.muted },
}));
