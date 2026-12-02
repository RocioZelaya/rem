import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { confirm, notify } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Body, Label, Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';
import { applyKindleRenames, kindleMessage } from './device';
import type { RenamePlan } from './names';
import { prettyFolder } from './scan';
import { syncKindle } from './sync';

/** Con miles de libros la lista sería eterna: se muestran los primeros y "y N más" */
const SHOWN = 150;

function Row({ path, before, after }: { path: string; before: string; after: string }) {
  return (
    <View style={{ gap: 2, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line }}>
      <Muted style={{ fontSize: 12, color: colors.inkFaint }} numberOfLines={1}>
        {prettyFolder(path.slice(0, path.lastIndexOf('/')))}
      </Muted>
      <Muted style={{ textDecorationLine: 'line-through' }}>{before}</Muted>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
        <View style={{ paddingTop: 3 }}>
          <Icon name="forward" size={14} color={colors.moss} />
        </View>
        <Body style={{ flex: 1, fontFamily: fonts.bodySemi }}>{after}</Body>
      </View>
    </View>
  );
}

const more = (n: number) => (n > SHOWN ? <Muted>{t('kindle.rename.more', { count: n - SHOWN })}</Muted> : null);

/** KIN-06: antes → después de cada libro del Kindle que cambia de nombre, y confirmar */
function RenamePreview({ plan }: { plan: RenamePlan }) {
  const { close } = useSheet();
  const [busy, setBusy] = useState(false);
  const count = plan.ops.length;

  const go = async () => {
    const ok = await confirm({
      title: t('kindle.rename.confirmTitle', { count }),
      message: t('kindle.rename.confirmMessage'),
      confirmLabel: t('kindle.rename.confirm'),
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await applyKindleRenames(plan.ops);
      // la lista de libros (y los sin leer) con los nombres nuevos; si falla, se arregla en la próxima sincronización
      await syncKindle().catch(() => undefined);
      close();
      notify(t('kindle.rename.doneTitle'), t('kindle.rename.done', { renamed: r.renamed, skipped: r.failed + plan.skipped.length }));
    } catch (e) {
      notify(t('kindle.rename.applyFailed'), kindleMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetBody scroll title={t('kindle.rename.title')}>
      <Muted>{count ? t('kindle.rename.intro', { count }) : t('kindle.rename.nothing')}</Muted>
      <View>
        {plan.ops.slice(0, SHOWN).map((op) => (
          <Row key={op.path} {...op} />
        ))}
        {more(count)}
      </View>
      {plan.skipped.length > 0 && (
        <View style={{ gap: 4 }}>
          <Label>{t('kindle.rename.skippedLabel', { count: plan.skipped.length })}</Label>
          <Muted>{t('kindle.rename.skippedHint')}</Muted>
          {plan.skipped.slice(0, SHOWN).map((s) => (
            <Row key={s.path} {...s} />
          ))}
          {more(plan.skipped.length)}
        </View>
      )}
      {busy ? <ActivityIndicator color={colors.moss} /> : count > 0 && <Button label={t('kindle.rename.go', { count })} icon="check" onPress={go} />}
    </SheetBody>
  );
}

export const openRenamePreview = (plan: RenamePlan) => openSheet(() => <RenamePreview plan={plan} />);
