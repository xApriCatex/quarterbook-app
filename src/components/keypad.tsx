// The number pad for amounts: big keys within thumb reach, works the same on the phone and in the browser preview.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { tap } from '@/components/ui';
import { F, NUM, themed } from '@/theme';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];
const LABEL: Record<string, string> = { '.': 'Decimal point', back: 'Delete last digit' };

export function Keypad({ onKey }: { onKey: (key: string) => void }) {
  const st = useSt();
  return (
    <View style={st.pad}>
      {KEYS.map(k => (
        <Pressable key={k} onPress={() => { tap(); onKey(k); }} accessibilityRole="keyboardkey" accessibilityLabel={LABEL[k] ?? k}
          style={({ pressed }) => [st.key, pressed && st.keyDown]}>
          <Text style={st.keyText} maxFontSizeMultiplier={1.4}>{k === 'back' ? '⌫' : k}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const useSt = themed(c => StyleSheet.create({
  pad: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  key: { width: '32%', flexGrow: 1, height: 52, borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' },
  keyDown: { backgroundColor: c.cardHigh },
  keyText: { fontFamily: F.sans, fontSize: 24, lineHeight: 30, color: c.text, ...NUM },
}));
