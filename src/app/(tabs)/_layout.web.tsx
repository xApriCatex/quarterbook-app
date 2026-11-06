// Browser preview only: simple bottom tabs standing in for the iPhone's native tab bar.
import { Tabs } from 'expo-router';

import { useC } from '@/theme';

export default function TabsLayout() {
  const c = useC();
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.line },
      tabBarActiveTintColor: c.accent, tabBarInactiveTintColor: c.muted, tabBarIconStyle: { display: 'none' }, tabBarLabelStyle: { fontSize: 15, marginBottom: 14 } }}>
      <Tabs.Screen name="index" options={{ title: 'Quarter' }} />
      <Tabs.Screen name="entries" options={{ title: 'Entries' }} />
      <Tabs.Screen name="export" options={{ title: 'Export' }} />
    </Tabs>
  );
}
