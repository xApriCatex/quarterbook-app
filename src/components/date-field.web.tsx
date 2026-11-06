// Browser preview version of the date picker.
import { useC } from '@/theme';

type Props = { value: string; onChange: (date: string) => void; max: string; label: string };

export function DateField({ value, onChange, max, label }: Props) {
  const c = useC();
  return (
    <input
      type="date"
      aria-label={label}
      value={value}
      max={max}
      onChange={e => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) onChange(e.target.value); }}
      style={{ background: c.card, color: c.text, border: `1px solid ${c.line}`, borderRadius: 10, padding: '8px 10px', fontSize: 16, colorScheme: c.scheme }}
    />
  );
}
