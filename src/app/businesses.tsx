// Income sources: each trade or property is kept separately, because HMRC wants an update for each one.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { attempt } from '@/components/attempt';
import { Body, Button, Card, Field, H2, Muted, Screen, Segmented } from '@/components/ui';
import { type BusinessKind, KIND_NAME } from '@/lib/categories';
import { NEEDS_PRO, usePro } from '@/lib/pro';
import { saveBusiness, useData } from '@/lib/store';

export default function Businesses() {
  const d = useData();
  const { pro } = usePro();
  // Pro: the first source is free; a further one needs Pro. Sources already here are never hidden or locked.
  const canAdd = pro || d.businesses.length === 0;
  const [name, setName] = useState('');
  const [kind, setKind] = useState<BusinessKind>('self');
  const [editing, setEditing] = useState<string | null>(null);
  const [rename, setRename] = useState('');
  const active = d.businesses.filter(b => !b.archived);
  const archived = d.businesses.filter(b => b.archived);

  const add = () => { if (name.trim() && attempt(() => saveBusiness({ name: name.trim(), kind }))) setName(''); };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {active.map(b => (
        <Card key={b.id}>
          {editing === b.id ? (
            <>
              <Field value={rename} onChangeText={setRename} accessibilityLabel={`New name for ${b.name}`} autoFocus />
              {/* QA L1: a blank name can't be saved, rather than closing as if it had been */}
              <Button label={rename.trim() ? 'Save name' : 'Type a name'} disabled={!rename.trim()}
                onPress={() => { if (rename.trim() && attempt(() => saveBusiness({ ...b, name: rename.trim() }))) setEditing(null); }} />
            </>
          ) : (
            <>
              <H2>{b.name}</H2>
              <Muted>{KIND_NAME[b.kind]} · {d.entries.filter(e => e.businessId === b.id).length} entries</Muted>
              <View style={{ gap: 8 }}>
                <Button label="Rename" kind="quiet" onPress={() => { setRename(b.name); setEditing(b.id); }} />
                {active.length > 1 ? (
                  <Button label="Stop using (keeps its entries)" kind="quiet" onPress={() => attempt(() => saveBusiness({ ...b, archived: true }))} />
                ) : null}
              </View>
            </>
          )}
        </Card>
      ))}

      <H2>Add another</H2>
      {canAdd ? (<>
      <Segmented options={[['self', 'Self-employed work'], ['property', 'Rental property']]} value={kind} onChange={setKind} />
      <Field placeholder={kind === 'self' ? 'e.g. Etsy shop' : 'e.g. Flat 2'} value={name} onChangeText={setName} onSubmitEditing={add}
        returnKeyType="done" accessibilityLabel="Name of the new income source" />
      <Button label={name.trim() ? `Add ${name.trim()}` : 'Type a name to add'} disabled={!name.trim()} onPress={add} />
      </>) : (
        <Card>
          <Body>{NEEDS_PRO.source}</Body>
          <Button label="See Quarterbook Pro" onPress={() => router.push('/pro')} />
        </Card>
      )}
      <Muted>Self-employed trades each get their own HMRC update. All your UK lets count as one property business, so their quarter pack adds them together; add them separately here if you want separate totals.</Muted>

      {archived.length ? (
        <>
          <H2>Not in use</H2>
          {archived.map(b => (
            <Card key={b.id}>
              <Muted>{b.name} · {KIND_NAME[b.kind]}</Muted>
              <Button label={`Use ${b.name} again`} kind="quiet" onPress={() => attempt(() => saveBusiness({ ...b, archived: false }))} />
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}
