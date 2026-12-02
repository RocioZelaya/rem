import { useXAccount } from '@/features/brainrot/x/account';
import { ProfileView } from '@/features/brainrot/x/ProfileView';

/** Tu perfil de X (X-11): portada, foto, bio y todos tus tweets y retweets juntos, el fijado primero */
export default function XProfileScreen() {
  const account = useXAccount();
  if (!account) return null;
  return <ProfileView handle={account.handle} mine hint={{ name: account.name, avatar: account.avatar }} />;
}
