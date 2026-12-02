import { useState } from 'react';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { amountInput, parseMoney } from '@/features/girlmath/balances';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';

/** Opciones para usar la misma sheet con otros montos (saldar una deuda, GM-04) */
export interface AmountOpts {
  title?: string;
  hint?: string;
  doneLabel?: string;
  /** tope: más que esto muestra `maxError` */
  max?: number;
  maxError?: string;
}

function AmountContent({ name, last, opts, onAnswer }: { name: string; last: number | null; opts: AmountOpts; onAnswer: (n: number) => void }) {
  const { close } = useSheet();
  const [text, setText] = useState(last ? amountInput(last) : '');
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    const n = parseMoney(text);
    if (!n) return setError(t('money.expense.errAmount'));
    // medio centavo de margen por redondeos
    if (opts.max != null && n > opts.max + 0.005) return setError(opts.maxError ?? t('money.expense.errAmount'));
    onAnswer(n);
    close();
  };
  return (
    <SheetBody title={opts.title ?? t('money.fixed.howMuch')}>
      <Muted>{name}</Muted>
      <Field
        label={t('common.amount')}
        value={text}
        onChangeText={(s) => (setText(s), setError(null))}
        placeholder="$0"
        keyboardType="decimal-pad"
        autoFocus
        selectTextOnFocus
        onSubmitEditing={done}
      />
      {!!opts.hint && !error && <Muted>{opts.hint}</Muted>}
      {!!error && <Muted style={{ color: colors.clayInk }}>{error}</Muted>}
      <Button label={opts.doneLabel ?? t('common.done')} icon="check" onPress={done} />
    </SheetBody>
  );
}

/** Pide un monto (fijo variable al marcarlo pagado, GM-11; saldar, GM-04), prellenado con `last`; null si cierra sin responder */
export function askAmount(name: string, last: number | null, opts: AmountOpts = {}): Promise<number | null> {
  return new Promise((resolve) => {
    let answered = false;
    openSheet(
      () => (
        <AmountContent
          name={name}
          last={last}
          opts={opts}
          onAnswer={(n) => {
            answered = true;
            resolve(n);
          }}
        />
      ),
      { onDismiss: () => !answered && resolve(null) },
    );
  });
}
