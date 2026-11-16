// Picking another date: the iPhone's own compact date picker.
import DateTimePicker from '@react-native-community/datetimepicker';

import { MIN_DATE } from '@/lib/model';
import { fromPickerDate, toPickerDate } from '@/lib/taxyear';
import { useC } from '@/theme';

type Props = { value: string; onChange: (date: string) => void; max: string; label: string };

export function DateField({ value, onChange, max, label }: Props) {
  const c = useC();
  return (
    <DateTimePicker
      value={toPickerDate(value)}
      mode="date"
      display="compact"
      themeVariant={c.scheme}
      accentColor={c.accent}
      maximumDate={toPickerDate(max)}
      minimumDate={toPickerDate(MIN_DATE)}
      onChange={(_, t) => t && onChange(fromPickerDate(t))}
      accessibilityLabel={label}
    />
  );
}
