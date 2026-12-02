import { useLocalSearchParams } from 'expo-router';
import { useXAccount, sameHandle } from '@/features/brainrot/x/account';
import { ProfileView } from '@/features/brainrot/x/ProfileView';

/** Perfil de otra persona en X (X-19): mismo diseño que el tuyo, con sus tweets y retweets */
export default function XUserScreen() {
  const { handle, name, avatar } = useLocalSearchParams<{ handle: string; name?: string; avatar?: string }>();
  const account = useXAccount();
  const h = String(handle ?? '').replace(/^@/, '');
  if (!h) return null;
  return <ProfileView key={h} handle={h} mine={sameHandle(h, account?.handle)} hint={{ name: name || null, avatar: avatar || null }} />;
}
