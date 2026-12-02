import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { Press } from '@/components/Press';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { confirm } from '@/components/sheets/dialogs';
import { openSheet } from '@/components/sheets/store';
import { Label, Muted } from '@/components/Text';
import { offerUndo } from '@/components/UndoToast';
import { groups, ME, people } from '@/db/girlmath';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { PersonPicker } from './PersonPicker';

const EMOJIS = ['🏖️', '🏠', '🍕', '✈️', '🎁', '🛒', '🎉', '💅', '🚕', '🌿'];

/** Grupo nuevo, o editar uno (`groupId`): nombre, emoji, sumar personas y sacar a las que ya están (con confirmación, GM-04) */
function GroupForm({ groupId, onCreated }: { groupId?: string; onCreated?: (id: string) => void }) {
  const { close } = useSheet();
  const [existing] = useState(() => (groupId ? groups.get(groupId) : null));
  // los que ya están en el grupo: tocarlos los saca en el momento (con deshacer), no al guardar
  const [locked, setLocked] = useState(() => (groupId ? groups.members(groupId).map((m) => m.id) : []));
  const [name, setName] = useState(existing?.name ?? '');
  const [emoji, setEmoji] = useState(existing?.emoji ?? EMOJIS[0]);
  const [members, setMembers] = useState<string[]>(locked.filter((id) => id !== ME));
  const [error, setError] = useState<string | null>(null);
  // si el grupo tiene un emoji que no está en la lista, que siga apareciendo para elegirlo
  const emojis = existing && !EMOJIS.includes(existing.emoji) ? [existing.emoji, ...EMOJIS] : EMOJIS;

  const removeMember = async (id: string) => {
    if (!groupId) return;
    const name = people.get(id)?.name ?? '';
    const used = groups.memberUsage(groupId, id);
    const ok = await confirm({
      title: t('moneyPeople.group.removeTitle', { name }),
      message: used ? t('moneyPeople.group.removeWarn', { count: used }) : t('moneyPeople.group.removeEmpty'),
      confirmLabel: t('moneyPeople.group.removeConfirm'),
      destructive: true,
    });
    if (!ok) return;
    const undo = groups.removeMember(groupId, id);
    setLocked((l) => l.filter((x) => x !== id));
    setMembers((m) => m.filter((x) => x !== id));
    offerUndo(t('moneyPeople.group.removed', { name }), () => {
      undo();
      setLocked((l) => (l.includes(id) ? l : [...l, id]));
      setMembers((m) => (m.includes(id) ? m : [...m, id]));
    });
  };

  const save = () => {
    if (!name.trim()) return setError(t('money.group.errName'));
    if (members.length === 0) return setError(t('money.group.errPeople'));
    if (groupId) {
      groups.edit(groupId, name, emoji, members.filter((id) => !locked.includes(id)));
      return close();
    }
    const id = groups.create(name, emoji, members);
    close();
    onCreated?.(id);
  };

  return (
    <SheetBody scroll title={groupId ? t('money.group.edit') : t('money.group.new')}>
      <Field label={t('common.name')} value={name} onChangeText={(s) => (setName(s), setError(null))} placeholder={t('money.group.namePlaceholder')} autoFocus />
      <View style={{ gap: 8 }}>
        <Label>{t('money.group.emoji')}</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {emojis.map((e) => (
            <Press
              key={e}
              onPress={() => setEmoji(e)}
              accessibilityRole="button"
              accessibilityState={{ selected: emoji === e }}
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: emoji === e ? colors.blush : colors.paper,
                borderWidth: 1,
                borderColor: emoji === e ? colors.blushDeep : colors.line,
              }}
            >
              <Text style={{ fontSize: 20 }}>{e}</Text>
            </Press>
          ))}
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <Label>{t('money.group.with')}</Label>
        <PersonPicker
          selected={members}
          onToggle={(id) => {
            if (id === ME) return;
            if (locked.includes(id)) return void removeMember(id);
            setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
          }}
        />
        <Muted>{groupId ? t('moneyPeople.group.editHint') : t('money.group.newHint')}</Muted>
      </View>
      {error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      <Button label={groupId ? t('common.save') : t('money.screen.createGroup')} icon="check" onPress={save} />
    </SheetBody>
  );
}

export const openGroupForm = (onCreated?: (id: string) => void) => openSheet(() => <GroupForm onCreated={onCreated} />);
export const openGroupEdit = (groupId: string) => openSheet(() => <GroupForm groupId={groupId} />);
