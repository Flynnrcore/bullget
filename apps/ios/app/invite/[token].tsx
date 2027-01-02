import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Page } from '@/components/Page';
import { supabase } from '@/lib/supabase';
import { getMobileErrorMessage } from '@/lib/getErrorMessage';
import { useActiveHousehold } from '@/providers/ActiveHouseholdProvider';
import { useAuth } from '@/providers/AuthProvider';
import { colors } from '@/theme';

export default function AcceptInvitationScreen() {
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token: string }>();
  const { user } = useAuth();
  const { setActiveHouseholdId, refreshHouseholds } = useActiveHousehold();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);

  const accept = async () => {
    if (!user) {
      setError('Сначала войдите в Bullget под аккаунтом, для которого предназначено приглашение.');
      return;
    }
    if (!token || !/^[0-9a-f]{64}$/.test(token)) {
      setError('Ссылка приглашения некорректна или повреждена.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error: acceptError } = await supabase.rpc('accept_household_invitation', {
        target_token: token,
      });
      if (acceptError) throw acceptError;
      if (typeof data !== 'string') throw new Error('Сервер не вернул бюджет приглашения.');
      await setActiveHouseholdId(data);
      refreshHouseholds();
      setAccepted(true);
    } catch (caught) {
      const message =
        caught && typeof caught === 'object' && 'message' in caught
          ? String((caught as { message?: unknown }).message ?? '')
          : '';
      if (/email address/i.test(message)) {
        setError('Войдите в аккаунт с тем email, на который было отправлено приглашение.');
      } else if (/invalid, expired, or already used/i.test(message)) {
        setError('Приглашение недействительно, уже использовано или срок его действия истёк.');
      } else {
        setError(getMobileErrorMessage(caught));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page>
      <View style={styles.container}>
        <Text style={styles.eyebrow}>BULLGET</Text>
        <Text style={styles.title}>{accepted ? 'Вы в команде!' : 'Приглашение в бюджет'}</Text>
        <Text style={styles.description}>
          {accepted
            ? 'Приглашение принято. Совместный бюджет выбран активным и появится в списке ваших бюджетов.'
            : 'После принятия приглашения общий бюджет появится в вашем аккаунте. Приглашение можно использовать только один раз.'}
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {accepted ? (
          <Pressable onPress={() => router.replace('/(tabs)')} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Перейти в бюджет</Text>
          </Pressable>
        ) : (
          <Pressable
            disabled={loading || !user}
            onPress={() => void accept()}
            style={[styles.primaryButton, (loading || !user) && styles.disabled]}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryButtonText}>Принять приглашение</Text>
            )}
          </Pressable>
        )}
        {!user && !accepted ? (
          <Text style={styles.hint}>
            Войдите в аккаунт, затем откройте ссылку приглашения повторно.
          </Text>
        ) : null}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', gap: 14 },
  eyebrow: { color: colors.accentSoft, fontSize: 11, fontWeight: '900', letterSpacing: 1.3 },
  title: { color: colors.text, fontSize: 27, fontWeight: '900' },
  description: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    padding: 15,
    alignItems: 'center',
    marginTop: 8,
  },
  primaryButtonText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  error: {
    color: colors.danger,
    backgroundColor: '#FCE8E6',
    borderRadius: 10,
    padding: 12,
    fontSize: 12,
    lineHeight: 18,
  },
  hint: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
});
