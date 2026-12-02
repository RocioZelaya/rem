import { ActivityIndicator, View } from 'react-native';
import { PaperCard } from '@/components/PaperCard';
import { Muted, Title } from '@/components/Text';
import { t } from '@/i18n';
import { colors } from '@/theme/tokens';
import { useIgReady } from './IgBridge';

/** La primera vez que se abre un chat: qué pasa y por qué puede tardar */
export function ChatLoading() {
  const ready = useIgReady();
  return (
    <View style={{ padding: 18, paddingTop: 30 }}>
      <PaperCard id="ig-chat-loading" paper="taped">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ActivityIndicator color={colors.rose} />
          <Title style={{ fontSize: 17, flex: 1 }}>{ready ? t('ig.chat.loadingTitle') : t('ig.opening')}</Title>
        </View>
        <Muted style={{ marginTop: 10, lineHeight: 20 }}>
          {t('ig.chat.loadingBody1')}
        </Muted>
        <Muted style={{ marginTop: 8, lineHeight: 20 }}>
          {t('ig.chat.loadingBody2')}
        </Muted>
      </PaperCard>
    </View>
  );
}
