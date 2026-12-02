import * as Haptics from 'expo-haptics';
import { Text, View } from 'react-native';
import { create } from 'zustand';
import { Press } from '@/components/Press';
import { notify } from '@/components/sheets/dialogs';
import { SheetBody } from '@/components/sheets/SheetBody';
import { useSheet } from '@/components/sheets/SheetHost';
import { openSheet } from '@/components/sheets/store';
import { Muted } from '@/components/Text';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import type { IgApi } from './IgBridge';
import { reactToMessage } from './inbox';

/** Las reacciones rápidas de Instagram */
const REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'];

function Picker({ to, onPick }: { to: string; onPick: (e: string) => void }) {
  const { close } = useSheet();
  return (
    <SheetBody title={t('ig.reaction.title')}>
      <Muted>{t('ig.reaction.hint', { name: to })}</Muted>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {REACTIONS.map((e) => (
          <Press
            key={e}
            onPress={() => {
              onPick(e);
              close();
            }}
            accessibilityRole="button"
            accessibilityLabel={t('ig.reaction.with', { emoji: e })}
            style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 28 }}>{e}</Text>
          </Press>
        ))}
      </View>
    </SheetBody>
  );
}

/** Sheet con los emojis; devuelve el elegido o null si se cerró */
function pickReaction(to: string): Promise<string | null> {
  return new Promise((resolve) => {
    let picked = false;
    openSheet(
      () => (
        <Picker
          to={to}
          onPick={(e) => {
            picked = true;
            resolve(e);
          }}
        />
      ),
      { onDismiss: () => !picked && resolve(null) },
    );
  });
}

/** Reacciones que mandaste desde rem, por id de mensaje */
export const useReactions = create<Record<string, string>>(() => ({}));

/** Elegir emoji y reaccionar al mensaje (se ve al instante; si Instagram falla, se deshace) */
export async function reactWithPicker(ig: IgApi, threadId: string, messageId: string, from: string) {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  const emoji = await pickReaction(from);
  if (!emoji) return;
  const key = messageId;
  const before = useReactions.getState()[key];
  useReactions.setState({ [key]: emoji });
  try {
    await reactToMessage(ig, threadId, messageId, emoji);
  } catch (e) {
    useReactions.setState({ [key]: before });
    notify(t('ig.reaction.failed'), e instanceof Error ? e.message : String(e));
  }
}
