import { Text, View } from 'react-native';
import { Button } from '../Button';
import { Icon, IconName } from '../Icon';
import { Press } from '../Press';
import { Muted } from '../Text';
import { SheetBody } from './SheetBody';
import { useSheet } from './context';
import { openSheet } from './store';
import { t } from '@/i18n';
import { colors, fonts, radius } from '@/theme/tokens';

/* Reemplazos de Alert.alert: todo sube como sheet y devuelve una promesa */

function ConfirmContent({ title, message, confirmLabel, destructive, hideCancel, onAnswer }: {
  title: string;
  message?: string;
  confirmLabel: string;
  destructive?: boolean;
  hideCancel?: boolean;
  onAnswer: (v: boolean) => void;
}) {
  const { close } = useSheet();
  const answer = (v: boolean) => {
    onAnswer(v);
    close();
  };
  return (
    <SheetBody title={title}>
      {message && <Muted style={{ fontSize: 15, lineHeight: 21 }}>{message}</Muted>}
      <View style={{ gap: 8 }}>
        <Button label={confirmLabel} tone={destructive ? 'danger' : 'primary'} onPress={() => answer(true)} />
        {!hideCancel && <Button label={t('common.cancel')} tone="soft" onPress={() => answer(false)} />}
      </View>
    </SheetBody>
  );
}

export function confirm(opts: {
  title: string;
  message?: string;
  confirmLabel?: string;
  destructive?: boolean;
  hideCancel?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const onAnswer = (v: boolean) => {
      answered = true;
      resolve(v);
    };
    openSheet(() => <ConfirmContent {...opts} confirmLabel={opts.confirmLabel ?? t('common.accept')} onAnswer={onAnswer} />, {
      onDismiss: () => !answered && resolve(false),
    });
  });
}

export interface ChoiceOption<K extends string> {
  key: K;
  label: string;
  hint?: string;
  icon?: IconName;
  destructive?: boolean;
}

function ChooseContent<K extends string>({ title, options, onPick }: {
  title: string;
  options: ChoiceOption<K>[];
  onPick: (k: K) => void;
}) {
  const { close } = useSheet();
  return (
    <SheetBody title={title}>
      <View style={{ gap: 8 }}>
        {options.map((o) => (
          <Press
            key={o.key}
            onPress={() => {
              onPick(o.key);
              close();
            }}
            accessibilityRole="button"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              minHeight: 56,
              paddingHorizontal: 14,
              borderRadius: radius.field,
              backgroundColor: colors.paper,
              borderWidth: 1,
              borderColor: colors.line,
            }}
          >
            {o.icon && <Icon name={o.icon} color={o.destructive ? colors.clay : colors.moss} />}
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.title, fontSize: 16, color: o.destructive ? colors.clayInk : colors.ink }}>{o.label}</Text>
              {o.hint && <Muted>{o.hint}</Muted>}
            </View>
          </Press>
        ))}
      </View>
    </SheetBody>
  );
}

export function choose<K extends string>(title: string, options: ChoiceOption<K>[]): Promise<K | null> {
  return new Promise((resolve) => {
    let picked = false;
    openSheet(
      () => (
        <ChooseContent
          title={title}
          options={options}
          onPick={(k) => {
            picked = true;
            resolve(k);
          }}
        />
      ),
      { onDismiss: () => !picked && resolve(null) },
    );
  });
}

/** Aviso simple con un botón */
export function notify(title: string, message?: string): Promise<void> {
  return confirm({ title, message, confirmLabel: t('common.done'), hideCancel: true }).then(() => undefined);
}
