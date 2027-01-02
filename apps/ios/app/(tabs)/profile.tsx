import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { Page } from '@/components/Page';
import { useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme';

export default function ProfileScreen() {
  const { user, signOut } = useAuth();
  const handleSignOut = () => {
    Alert.alert('Выйти из аккаунта?', 'Вы сможете войти снова в любое время.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Выйти',
        style: 'destructive',
        onPress: () => {
          void signOut().catch(() =>
            Alert.alert('Не удалось выйти', 'Проверьте подключение и попробуйте ещё раз.'),
          );
        },
      },
    ]);
  };

  return (
    <Page>
      <Text style={styles.eyebrow}>АККАУНТ</Text>
      <Text style={styles.title}>Профиль</Text>
      <Text style={styles.email}>{user?.email ?? 'Пользователь'}</Text>
      <Pressable onPress={handleSignOut} style={styles.button}>
        <Text style={styles.buttonText}>Выйти из аккаунта</Text>
      </Pressable>
    </Page>
  );
}

const styles = StyleSheet.create({
  eyebrow: { color: colors.accentSoft, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: colors.text, fontSize: 30, fontWeight: '800', marginTop: 8 },
  email: { color: colors.textSecondary, fontSize: 15, marginTop: 14 },
  button: {
    marginTop: 32,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: colors.danger, fontSize: 15, fontWeight: '700' },
});
