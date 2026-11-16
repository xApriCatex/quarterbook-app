// A receipt photo full size, over the whole screen. Pinch to zoom uses iOS's own zooming scroll view (no extra library);
// double-tap and drag work as in Photos. VoiceOver lands on the photo and the Close button and nothing behind them
// (accessibilityViewIsModal), and the two-finger scrub gesture closes it too (onRequestClose / onAccessibilityEscape).
import { Image, Modal, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useC } from '@/theme';

import { useLockCover } from './lock-gate';

import { Button } from './ui';

export function ReceiptViewer({ uri, number, onClose }: { uri: string | null; number: number; onClose: () => void }) {
  const c = useC();
  const { width, height } = useWindowDimensions();
  // The app lock: the photo floats above the lock's cover, so it hides itself for the app switcher and steps aside while
  // the book is locked (it comes back once Face ID lets the owner in).
  const { covered, locked } = useLockCover();
  return (
    <Modal visible={!!uri && !locked} animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={[st.screen, { backgroundColor: c.bg }]} accessibilityViewIsModal onAccessibilityEscape={onClose}>
        <View style={st.bar}>
          <Button label="Close the photo" kind="quiet" onPress={onClose} hint="Goes back to the entry" />
        </View>
        <ScrollView testID="receipt-zoom" style={{ flex: 1 }} contentContainerStyle={st.zoom} maximumZoomScale={5} minimumZoomScale={1}
          centerContent bouncesZoom showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>
          {uri && !covered ? (
            <Image source={{ uri }} style={{ width, height: height * 0.8 }} resizeMode="contain" accessible accessibilityRole="image"
              accessibilityLabel={`Receipt photo ${number}, full size. Pinch to zoom.`} />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1 },
  bar: { paddingHorizontal: 16, paddingVertical: 8, alignItems: 'flex-end' },
  zoom: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
});
