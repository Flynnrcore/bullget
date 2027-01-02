import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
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
      <Link href="/household" asChild>
        <Pressable style={styles.navigationCard}>
          <View style={styles.navigationCopy}>
            <Text style={styles.navigationTitle}>Семья и доступ</Text>
            <Text style={styles.navigationDescription}>
              Бюджеты, участники, приглашения и права
            </Text>
          </View>
          <Text style={styles.navigationArrow}>›</Text>
        </Pressable>
      </Link>
      <Link href="/history" asChild>
        <Pressable style={styles.navigationCard}>
          <View style={styles.navigationCopy}>
            <Text style={styles.navigationTitle}>История</Text>
            <Text style={styles.navigationDescription}>Операции и журнал изменений бюджета</Text>
          </View>
          <Text style={styles.navigationArrow}>›</Text>
        </Pressable>
      </Link>
      <Link href="/recurring" asChild>
        <Pressable style={styles.navigationCard}>
          <View style={styles.navigationCopy}>
            <Text style={styles.navigationTitle}>Регулярные операции</Text>
            <Text style={styles.navigationDescription}>
              Подписки, платежи и поступления по расписанию
            </Text>
          </View>
          <Text style={styles.navigationArrow}>›</Text>
        </Pressable>
      </Link>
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
  navigationCard: {
    marginTop: 28,
    padding: 16,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navigationCopy: { flex: 1, gap: 5 },
  navigationTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  navigationDescription: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  navigationArrow: { color: colors.accent, fontSize: 28, marginLeft: 10 },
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
