import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { useQuery } from '@/db';
import { t } from '@/i18n';
import { ME, people, type Person } from '@/db/girlmath';
import { colors } from '@/theme/tokens';

/**
 * Suma la persona escrita una sola vez por cada "+ persona" (`done`): si ya existe alguien con ese nombre la reusa,
 * y si ya estaba elegida no la vuelve a tocar (`onToggle` la sacaría). `finish` cierra el campo.
 */
export function addOnce(
  done: { current: boolean },
  name: string,
  selected: string[],
  onToggle: (id: string) => void,
  finish: () => void,
) {
  if (done.current) return;
  done.current = true;
  finish();
  if (!name.trim()) return;
  const p = people.findOrAdd(name);
  if (!selected.includes(p.id)) onToggle(p.id);
}

/**
 * Chips de personas con opción de agregar una nueva en el momento.
 * `only` limita a ciertas personas (los miembros de un grupo).
 * `readOnly` (DIS-13): solo las elegidas, sin responder.
 */
export function PersonPicker({ selected, onToggle, only, allowAdd = true, single, readOnly }: {
  selected: string[];
  onToggle: (id: string) => void;
  only?: Person[];
  allowAdd?: boolean;
  single?: boolean;
  readOnly?: boolean;
}) {
  const everyone = useQuery(() => people.list());
  const all = only ?? everyone;
  const list = readOnly ? all.filter((p) => selected.includes(p.id)) : all;
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  // "listo" y perder el foco llaman los dos a `add` con el mismo nombre: sin esta guardia la persona quedaba doble (GM-04)
  const added = useRef(false);
  const startAdding = () => {
    added.current = false;
    setAdding(true);
  };

  const add = () =>
    addOnce(added, name, selected, onToggle, () => {
      setName('');
      setAdding(false);
    });

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {list.map((p) => (
          <Chip
            key={p.id}
            small
            label={p.id === ME ? t('money.me') : p.name}
            active={selected.includes(p.id)}
            color={p.color}
            ink={colors.ink}
            disabled={readOnly}
            onPress={() => onToggle(p.id)}
          />
        ))}
        {allowAdd && !single && !adding && !readOnly && <Chip small label={t('money.addPerson')} onPress={startAdding} />}
      </View>
      {adding && (
        <Field value={name} onChangeText={setName} placeholder={t('common.name')} autoFocus onSubmitEditing={add} onBlur={add} returnKeyType="done" />
      )}
    </View>
  );
}
