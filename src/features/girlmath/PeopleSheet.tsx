import * as Haptics from 'expo-haptics';
import { View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { IconButton } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Icon } from '@/components/Icon';
import { ScrollPress } from '@/components/Press';
import { SheetBody } from '@/components/sheets/SheetBody';
import { confirm } from '@/components/sheets/dialogs';
import { openSheet } from '@/components/sheets/store';
import { Body, Muted } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { useQuery } from '@/db';
import { hiddenPeople, ME, people, toggleHiddenPerson, type Person, type PersonUsage } from '@/db/girlmath';
import { t } from '@/i18n';
import { colors, fonts, radius } from '@/theme/tokens';

/** "· 3 gastos · 1 pago" / "· sin gastos" */
const usageLabel = (p: PersonUsage) =>
  [p.expenses ? t('moneyPeople.people.expenses', { count: p.expenses }) : t('moneyPeople.people.noExpenses'),
    ...(p.payments ? [t('moneyPeople.people.payments', { count: p.payments })] : [])]
    .map((s) => ` · ${s}`)
    .join('');

/** Qué se lleva borrarla: "sus partes en 2 gastos, 1 gasto que pagó y sus 3 pagos" */
export function removeMessage(p: Pick<PersonUsage, 'expenses' | 'paid' | 'payments'>): string {
  const parts = p.expenses - p.paid;
  const items = [
    ...(parts > 0 ? [t('moneyPeople.people.parts', { count: parts })] : []),
    ...(p.paid > 0 ? [t('moneyPeople.people.paid', { count: p.paid })] : []),
    ...(p.payments > 0 ? [t('moneyPeople.people.paymentsOf', { count: p.payments })] : []),
  ];
  if (items.length === 0) return t('moneyPeople.people.removeEmpty');
  const list = items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')}${t('moneyPeople.people.and')}${items[items.length - 1]}`;
  return t('moneyPeople.people.removeMessage', { list });
}

async function removePerson(p: PersonUsage) {
  const ok = await confirm({
    title: t('moneyPeople.people.removeTitle', { name: p.name }),
    message: removeMessage(p),
    confirmLabel: t('moneyPeople.people.confirm'),
    destructive: true,
  });
  if (!ok) return;
  const undo = people.remove(p.id);
  offerUndo(t('moneyPeople.people.removed', { name: p.name }), undo);
}

function PersonLine({ p, hidden }: { p: PersonUsage; hidden: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 }}>
      <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: p.color }} />
      <Body numberOfLines={1} style={{ flex: 1, color: hidden ? colors.inkFaint : colors.ink }}>
        <Body style={{ fontFamily: fonts.bodyBold, color: hidden ? colors.inkFaint : colors.ink }}>{p.name}</Body>
        <Muted>{usageLabel(p)}</Muted>
      </Body>
      <IconButton
        name={hidden ? 'eyeOff' : 'eye'}
        size={18}
        color={hidden ? colors.roseInk : colors.inkFaint}
        label={t(hidden ? 'moneyPeople.people.show' : 'moneyPeople.people.hide', { name: p.name })}
        onPress={() => {
          Haptics.selectionAsync();
          toggleHiddenPerson(p.id);
        }}
      />
      <IconButton name="trash" size={18} color={colors.clay} label={t('moneyPeople.people.remove', { name: p.name })} onPress={() => removePerson(p)} />
    </View>
  );
}

/** Sheet "personas" (GM-13): todas menos "yo", con su ojito (chip de filtro) y borrar */
function PeopleSheet() {
  const list = useQuery(people.usage);
  const hidden = useQuery(hiddenPeople);
  return (
    <SheetBody scroll title={t('moneyPeople.people.title')}>
      {list.length === 0 ? (
        <Muted>{t('moneyPeople.people.empty')}</Muted>
      ) : (
        <>
          <Muted>{t('moneyPeople.people.hint')}</Muted>
          <View style={{ gap: 2 }}>
            {list.map((p) => (
              <PersonLine key={p.id} p={p} hidden={hidden.includes(p.id)} />
            ))}
          </View>
        </>
      )}
    </SheetBody>
  );
}

export const openPeopleSheet = () => openSheet(() => <PeopleSheet />);

/** Margen lateral de la pantalla: la fila llega hasta el borde y arranca alineada (como `ChipRow` con `scroll`) */
const GUTTER = 16;

/**
 * Chips `total · yo · personas` (GM-08) y, al final, uno chico punteado con un lápiz que abre la sheet "personas" (GM-13).
 * `chips` ya viene filtrado (con movimiento y sin ocultar).
 */
export function PeopleFilterRow({ chips, value, onChange }: { chips: Person[]; value: string; onChange: (v: string) => void }) {
  const options = [
    { value: 'total', label: t('money.screen.total'), color: undefined as string | undefined, ink: undefined as string | undefined },
    ...chips.map((p) => ({
      value: p.id,
      label: p.id === ME ? t('money.me') : p.name,
      color: p.id === ME ? undefined : p.color,
      ink: p.id === ME ? undefined : colors.ink,
    })),
  ];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ marginHorizontal: -GUTTER, flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{ gap: 6, paddingHorizontal: GUTTER, alignItems: 'center' }}
    >
      {options.map((o) => (
        <Chip key={o.value} small inScroll label={o.label} active={value === o.value} color={o.color} ink={o.ink} onPress={() => onChange(o.value)} />
      ))}
      <ScrollPress
        onPress={openPeopleSheet}
        accessibilityRole="button"
        accessibilityLabel={t('moneyPeople.people.open')}
        hitSlop={6}
        style={{
          width: 34,
          minHeight: 28,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radius.chip,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: colors.inkFaint,
        }}
      >
        <Icon name="pencil" size={14} color={colors.inkSoft} />
      </ScrollPress>
    </ScrollView>
  );
}
