// Browser preview version of the date picker.
import { MIN_DATE } from '@/lib/model';
import { useC } from '@/theme';

type Props = { value: string; onChange: (date: string) => void; max: string; label: string };

export function DateField({ value, onChange, max, label }: Props) {
  const c = useC();
  return (
    <input
      type="date"
      aria-label={label}
      value={value}
      min={MIN_DATE} // 42s: the calendar stops at the earliest date the app reads back, as the iPhone picker does
      max={max}
      onChange={e => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= max && v >= MIN_DATE) onChange(v); }}
      style={{ background: c.card, color: c.text, border: `1px solid ${c.line}`, borderRadius: 10, padding: '8px 10px', fontSize: 16, colorScheme: c.scheme }}
    />
  );
}
