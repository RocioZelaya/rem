import * as Haptics from 'expo-haptics';
import { Text, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { Press } from '@/components/Press';
import { notes } from '@/db/notes';
import type { NoteRow } from '@/db/types';
import { t } from '@/i18n';
import { colors, fonts } from '@/theme/tokens';

export const toggleHidden = (note: NoteRow) => {
  Haptics.selectionAsync();
  notes.setHidden(note.id, !note.hidden);
};

export const EyeIcon = ({ hidden }: { hidden: boolean }) => (
  <View style={{ width: 30, height: 30, alignItems: 'center', justifyContent: 'center' }}>
    <Icon name={hidden ? 'eyeOff' : 'eye'} size={18} color={hidden ? colors.roseInk : colors.inkFaint} />
  </View>
);

/** Ojito para ocultar el contenido de una nota en la vista previa; queda guardado */
export function HideToggle({ note }: { note: NoteRow }) {
  const hidden = !!note.hidden;
  return (
    <Press
      onPress={() => toggleHidden(note)}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={hidden ? t('notes.hide.show') : t('notes.hide.hide')}
    >
      <EyeIcon hidden={hidden} />
    </Press>
  );
}

/** Lo que se ve en lugar del contenido oculto */
export function HiddenContent() {
  return (
    <View style={{ gap: 6, paddingVertical: 4 }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.line }} />
        ))}
      </View>
      <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: colors.inkFaint }}>{t('notes.hide.hidden')}</Text>
    </View>
  );
}
