import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Link, Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { getMobileErrorMessage } from '@/lib/getErrorMessage';
import { useAuth } from '@/providers/AuthProvider';
import { colors, spacing } from '@/theme';

type AuthFormProps = { mode: 'sign-in' | 'sign-up' };

export function AuthForm({ mode }: AuthFormProps) {
  const isSignUp = mode === 'sign-up';
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Redirect href="/(tabs)" />;

  const submit = async () => {
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const result = isSignUp
        ? await supabase.auth.signUp({ email: email.trim(), password })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (isSignUp && !result.data.session) {
        setNotice('Проверьте почту — отправили письмо для подтверждения регистрации.');
      }
    } catch (caughtError) {
      setError(getMobileErrorMessage(caughtError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brandMark}>
            <Text style={styles.brandMarkText}>B</Text>
          </View>
          <Text style={styles.brand}>bullget</Text>
          <Text style={styles.title}>{isSignUp ? 'Создайте аккаунт' : 'Рады вас видеть'}</Text>
          <Text style={styles.subtitle}>
            {isSignUp
              ? 'Начните управлять личными и семейными финансами.'
              : 'Войдите, чтобы продолжить планировать бюджет.'}
          </Text>

          <View style={styles.form}>
            <Text style={styles.label}>Электронная почта</Text>
            <TextInput
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="name@example.com"
              placeholderTextColor={colors.textSecondary}
              style={styles.input}
              textContentType="emailAddress"
              value={email}
            />
            <Text style={styles.label}>Пароль</Text>
            <TextInput
              autoCapitalize="none"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              onChangeText={setPassword}
              placeholder="Не менее 6 символов"
              placeholderTextColor={colors.textSecondary}
              secureTextEntry
              style={styles.input}
              textContentType={isSignUp ? 'newPassword' : 'password'}
              value={password}
            />
            {!!error && <Text style={styles.error}>{error}</Text>}
            {!!notice && <Text style={styles.notice}>{notice}</Text>}
            <Pressable
              accessibilityRole="button"
              disabled={submitting || !email.trim() || password.length < 6}
              onPress={() => void submit()}
              style={({ pressed }) => [
                styles.submit,
                pressed && styles.submitPressed,
                (submitting || !email.trim() || password.length < 6) && styles.submitDisabled,
              ]}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.submitText}>{isSignUp ? 'Зарегистрироваться' : 'Войти'}</Text>
              )}
            </Pressable>
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.switchText}>
              {isSignUp ? 'Уже есть аккаунт?' : 'Впервые в Bullget?'}
            </Text>
            <Link href={isSignUp ? '/(auth)/sign-in' : '/(auth)/sign-up'} style={styles.switchLink}>
              {isSignUp ? 'Войти' : 'Создать аккаунт'}
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  keyboard: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 36 },
  brandMark: {
    width: 52,
    height: 52,
    borderRadius: 17,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  brandMarkText: { color: '#FFFFFF', fontSize: 30, fontWeight: '800' },
  brand: { color: colors.accent, fontSize: 20, fontWeight: '800', letterSpacing: 0.4 },
  title: { color: colors.text, fontSize: 29, fontWeight: '800', marginTop: 34 },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 9,
    maxWidth: 310,
  },
  form: { marginTop: 30 },
  label: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 8 },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    color: colors.text,
    fontSize: 16,
    marginBottom: 18,
  },
  submit: {
    minHeight: 54,
    borderRadius: 15,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  submitPressed: { opacity: 0.88 },
  submitDisabled: { opacity: 0.45 },
  submitText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 13, marginBottom: 12, lineHeight: 19 },
  notice: { color: colors.accent, fontSize: 13, marginBottom: 12, lineHeight: 19 },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 26,
  },
  switchText: { color: colors.textSecondary, fontSize: 14 },
  switchLink: { color: colors.accent, fontSize: 14, fontWeight: '700' },
});
