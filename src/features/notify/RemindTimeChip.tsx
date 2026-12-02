import { Chip } from '@/components/Chip';
import { pickTime } from '@/components/DateTimeFields';
import { choose } from '@/components/sheets/dialogs';
import { t } from '@/i18n';
import { enableNotify } from './enable';

/** Chip "aviso 08:00" / "sin aviso": elegir una hora prende los avisos de dailies (y pide permiso si hace falta) */
export function RemindTimeChip({ value, onChange, what }: { value: string | null; onChange: (at: string | null) => void; what: string }) {
  const pick = () =>
    pickTime(value ?? '09:00', (at) => {
      onChange(at);
      enableNotify('dailies');
    });
  const press = async () => {
    if (!value) return pick();
    const r = await choose(t('notify.chip.title', { what }), [
      { key: 'time', label: t('notify.chip.changeTime'), hint: value, icon: 'bell' },
      { key: 'off', label: t('notify.chip.off'), icon: 'close' },
    ]);
    if (r === 'time') pick();
    if (r === 'off') onChange(null);
  };
  return <Chip small label={value ? t('notify.chip.at', { time: value }) : t('notify.chip.off')} active={!!value} onPress={press} />;
}
