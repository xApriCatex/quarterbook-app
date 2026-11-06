import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { useC } from '@/theme';

export default function TabsLayout() {
  const c = useC();
  return (
    <NativeTabs tintColor={c.accent} labelStyle={{ color: c.muted }} backgroundColor={c.bg}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Quarter</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'calendar', selected: 'calendar' }} md={{ default: 'calendar_month', selected: 'calendar_month' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="entries">
        <NativeTabs.Trigger.Label>Entries</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'list.bullet', selected: 'list.bullet' }} md={{ default: 'list', selected: 'list' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="export">
        <NativeTabs.Trigger.Label>Export</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'square.and.arrow.up', selected: 'square.and.arrow.up' }} md={{ default: 'ios_share', selected: 'ios_share' }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
