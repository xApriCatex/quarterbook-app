// Picking another date: the iPhone's own compact date picker.
import DateTimePicker from '@react-native-community/datetimepicker';

import { ymd } from '@/lib/taxyear';
import { useC } from '@/theme';

type Props = { value: string; onChange: (date: string) => void; max: string; label: string };

export function DateField({ value, onChange, max, label }: Props) {
  const c = useC();
  const [y, m, d] = value.split('-').map(Number);
  const [my, mm, md] = max.split('-').map(Number);
  return (
    <DateTimePicker
      value={new Date(y, m - 1, d, 12)}
      mode="date"
      display="compact"
      themeVariant={c.scheme}
      accentColor={c.accent}
      maximumDate={new Date(my, mm - 1, md, 23, 59)}
      onChange={(_, t) => t && onChange(ymd(t.getFullYear(), t.getMonth() + 1, t.getDate()))}
      accessibilityLabel={label}
    />
  );
}
