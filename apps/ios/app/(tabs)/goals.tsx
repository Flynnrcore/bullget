import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Page } from '@/components/Page';
import { supabase } from '@/lib/supabase';
import { getMobileErrorMessage } from '@/lib/getErrorMessage';
import { useActiveHousehold } from '@/providers/ActiveHouseholdProvider';
import { useAuth } from '@/providers/AuthProvider';
import { colors, spacing } from '@/theme';

type Goal = {
  id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  currency: string;
  target_date: string | null;
  created_by: string;
  account_id: string | null;
};
type SavingsAccount = { id: string; name: string; balance: number; currency: string };
type FormState = {
  name: string;
  targetAmount: string;
  currentAmount: string;
  currency: string;
  accountId: string;
  targetDate: string;
};
const emptyForm = (currency: string): FormState => ({
  name: '',
  targetAmount: '',
  currentAmount: '0',
  currency,
  accountId: '',
  targetDate: '',
});
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);

export default function GoalsScreen() {
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [accounts, setAccounts] = useState<SavingsAccount[]>([]);
  const [isHouseholdOwner, setIsHouseholdOwner] = useState(false);
  const [form, setForm] = useState<FormState>(() => emptyForm('RUB'));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const loadData = useCallback(async () => {
    if (!activeHouseholdId || !user) {
      setGoals([]);
      setAccounts([]);
      setIsHouseholdOwner(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [membershipResult, goalsResult, accountsResult] = await Promise.all([
      supabase
        .from('household_members')
        .select('role')
        .eq('household_id', activeHouseholdId)
        .eq('user_id', user.id)
        .single(),
      supabase
        .from('savings_goals')
        .select(
          'id, name, target_amount, current_amount, currency, target_date, created_by, account_id',
        )
        .eq('household_id', activeHouseholdId)
        .order('created_at', { ascending: false }),
      supabase
        .from('accounts')
        .select('id, name, balance, currency')
        .eq('household_id', activeHouseholdId)
        .eq('visibility', 'shared')
        .eq('is_archived', false)
        .order('created_at', { ascending: true }),
    ]);
    if (membershipResult.error) throw membershipResult.error;
    if (goalsResult.error) throw goalsResult.error;
    if (accountsResult.error) throw accountsResult.error;
    setIsHouseholdOwner(membershipResult.data.role === 'owner');
    setGoals((goalsResult.data ?? []) as Goal[]);
    setAccounts((accountsResult.data ?? []) as SavingsAccount[]);
    setForm((current) => {
      if (current.accountId) return current;
      const availableCurrencies = new Set((accountsResult.data ?? []).map((item) => item.currency));
      if (availableCurrencies.has(current.currency)) return current;
      return {
        ...current,
        currency: (accountsResult.data?.[0]?.currency as string | undefined) ?? 'RUB',
      };
    });
  }, [activeHouseholdId, user]);

  useEffect(() => {
    let active = true;
    // Async loader owns loading and result state; updates follow the network response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData()
      .catch((caught: unknown) => {
        if (active) setError(getMobileErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData, revision]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadData();
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setRefreshing(false);
    }
  }, [loadData]);

  const totals = useMemo(() => {
    const values = new Map<string, { current: number; target: number }>();
    goals.forEach((goal) => {
      const total = values.get(goal.currency) ?? { current: 0, target: 0 };
      total.current += Number(goal.current_amount);
      total.target += Number(goal.target_amount);
      values.set(goal.currency, total);
    });
    return [...values.entries()];
  }, [goals]);

  const linkedAccount = accounts.find((item) => item.id === form.accountId);
  const availableAccounts = accounts.filter(
    (item) =>
      item.currency === form.currency &&
      !goals.some((goal) => goal.account_id === item.id && goal.id !== editingId),
  );

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyForm(accounts[0]?.currency ?? 'RUB'));
    setError(null);
  };

  const updateForm = (patch: Partial<FormState>) =>
    setForm((current) => ({ ...current, ...patch }));

  const saveGoal = async () => {
    if (!user || !activeHouseholdId) {
      setError('Выберите бюджет, чтобы управлять целями.');
      return;
    }
    const target = Number(form.targetAmount.replace(',', '.'));
    const current = Number(form.currentAmount.replace(',', '.'));
    if (
      !form.name.trim() ||
      !Number.isFinite(target) ||
      target <= 0 ||
      !Number.isFinite(current) ||
      current < 0 ||
      (!form.accountId && current > target)
    ) {
      setError('Проверьте название и суммы: накоплено не может быть больше целевой суммы.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const values = {
        name: form.name.trim(),
        target_amount: target,
        current_amount: form.accountId ? Math.max(Number(linkedAccount?.balance ?? 0), 0) : current,
        currency: form.currency,
        target_date: form.targetDate.trim() || null,
        account_id: form.accountId || null,
      };
      const result = editingId
        ? await supabase.from('savings_goals').update(values).eq('id', editingId)
        : await supabase.from('savings_goals').insert({
            ...values,
            household_id: activeHouseholdId,
            created_by: user.id,
            visibility: 'shared',
          });
      if (result.error) throw result.error;
      resetForm();
      setRevision((value) => value + 1);
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const editGoal = (goal: Goal) => {
    setEditingId(goal.id);
    setForm({
      name: goal.name,
      targetAmount: String(goal.target_amount),
      currentAmount: String(goal.current_amount),
      currency: goal.currency,
      accountId: goal.account_id ?? '',
      targetDate: goal.target_date ?? '',
    });
    setError(null);
  };

  const deleteGoal = (goal: Goal) => {
    Alert.alert(
      'Удалить цель накоплений?',
      `Цель «${goal.name}» будет удалена. Это действие нельзя отменить.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const { error: deleteError } = await supabase
                .from('savings_goals')
                .delete()
                .eq('id', goal.id);
              if (deleteError) {
                setError(getMobileErrorMessage(deleteError));
                return;
              }
              if (editingId === goal.id) resetForm();
              setRevision((value) => value + 1);
            })();
          },
        },
      ],
    );
  };

  return (
    <Page>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Накопления</Text>
        <Text style={styles.title}>Цели</Text>
        <Text style={styles.subtitle}>
          Отслеживайте прогресс и приближайтесь к важным покупкам и планам.
        </Text>
      </View>

      <ScrollView
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
        contentContainerStyle={styles.content}
      >
        {error ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => setError(null)}>
              <Text style={styles.dismiss}>Скрыть</Text>
            </Pressable>
          </View>
        ) : null}

        {totals.map(([currency, value]) => (
          <View key={currency} style={styles.totalCard}>
            <Text style={styles.muted}>{currency} · накоплено</Text>
            <Text style={styles.totalAmount}>{money(value.current, currency)}</Text>
            <Text style={styles.muted}>из {money(value.target, currency)}</Text>
          </View>
        ))}

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>{editingId ? 'Изменить цель' : 'Новая цель'}</Text>
          <Text style={styles.label}>Название</Text>
          <TextInput
            value={form.name}
            onChangeText={(name) => updateForm({ name })}
            placeholder="Например, отпуск"
            maxLength={100}
            style={styles.input}
          />
          <Text style={styles.label}>Целевая сумма · {form.currency}</Text>
          <TextInput
            value={form.targetAmount}
            onChangeText={(targetAmount) => updateForm({ targetAmount })}
            keyboardType="decimal-pad"
            placeholder="100000"
            style={styles.input}
          />
          <Text style={styles.label}>Счёт для накопления</Text>
          <View style={styles.choices}>
            <Choice
              active={!form.accountId}
              label="Без привязки"
              onPress={() => updateForm({ accountId: '', currentAmount: '0' })}
            />
            {availableAccounts.map((account) => (
              <Choice
                key={account.id}
                active={form.accountId === account.id}
                label={account.name}
                onPress={() =>
                  updateForm({
                    accountId: account.id,
                    currency: account.currency,
                    currentAmount: String(Math.max(Number(account.balance), 0)),
                  })
                }
              />
            ))}
          </View>
          {form.accountId ? (
            <View style={styles.linkedHint}>
              <Text style={styles.linkedHintText}>
                Прогресс рассчитывается автоматически по балансу счёта «
                {linkedAccount?.name ?? 'Счёт'}» (
                {money(Math.max(Number(linkedAccount?.balance ?? 0), 0), form.currency)}).
                Используйте отдельный счёт для этой цели.
              </Text>
            </View>
          ) : (
            <>
              <Text style={styles.label}>Уже накоплено</Text>
              <TextInput
                value={form.currentAmount}
                onChangeText={(currentAmount) => updateForm({ currentAmount })}
                keyboardType="decimal-pad"
                style={styles.input}
              />
              <Text style={styles.label}>Валюта</Text>
              <View style={styles.choices}>
                {[...new Set(['RUB', ...accounts.map((item) => item.currency)])].map((currency) => (
                  <Choice
                    key={currency}
                    active={form.currency === currency}
                    label={currency}
                    onPress={() => updateForm({ currency, accountId: '' })}
                  />
                ))}
              </View>
            </>
          )}
          <Text style={styles.label}>Желаемая дата · ГГГГ-ММ-ДД</Text>
          <TextInput
            value={form.targetDate}
            onChangeText={(targetDate) => updateForm({ targetDate })}
            placeholder="2027-12-31"
            maxLength={10}
            style={styles.input}
          />
          <View style={styles.actions}>
            <Pressable
              disabled={saving}
              onPress={() => void saveGoal()}
              style={[styles.primaryButton, saving && styles.disabled]}
            >
              {saving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  {editingId ? 'Сохранить' : 'Добавить цель'}
                </Text>
              )}
            </Pressable>
            {editingId ? (
              <Pressable disabled={saving} onPress={resetForm} style={styles.cancelButton}>
                <Text style={styles.cancelText}>Отмена</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Мои цели</Text>
          <Text style={styles.muted}>{goals.length}</Text>
        </View>
        {loading ? (
          <ActivityIndicator color={colors.accent} style={styles.loader} />
        ) : goals.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Целей пока нет</Text>
            <Text style={styles.muted}>
              Создайте первую — например, на отпуск или крупную покупку.
            </Text>
          </View>
        ) : (
          goals.map((goal) => {
            const progress = Math.min(
              100,
              Math.max(0, (Number(goal.current_amount) / Number(goal.target_amount)) * 100),
            );
            const account = accounts.find((item) => item.id === goal.account_id);
            const canEdit = isHouseholdOwner || goal.created_by === user?.id;
            return (
              <View key={goal.id} style={styles.goalCard}>
                <View style={styles.goalTop}>
                  <View style={styles.goalHeading}>
                    <Text style={styles.goalName}>{goal.name}</Text>
                    {goal.target_date ? (
                      <Text style={styles.muted}>
                        Цель: {new Date(`${goal.target_date}T00:00:00`).toLocaleDateString('ru-RU')}
                      </Text>
                    ) : null}
                    {goal.account_id ? (
                      <Text style={styles.muted}>Счёт: {account?.name ?? 'Привязанный счёт'}</Text>
                    ) : null}
                  </View>
                  {canEdit ? (
                    <View style={styles.goalActions}>
                      <Pressable onPress={() => editGoal(goal)}>
                        <Text style={styles.link}>Изменить</Text>
                      </Pressable>
                      <Pressable onPress={() => deleteGoal(goal)}>
                        <Text style={styles.deleteText}>Удалить</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progress}%` }]} />
                </View>
                <View style={styles.goalBottom}>
                  <Text style={styles.goalAmount}>
                    {money(Number(goal.current_amount), goal.currency)} из{' '}
                    {money(Number(goal.target_amount), goal.currency)}
                  </Text>
                  <Text style={styles.progressLabel}>{Math.round(progress)}%</Text>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </Page>
  );
}

function Choice({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.choice, active && styles.choiceActive]}>
      <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { paddingBottom: spacing.md },
  eyebrow: { color: colors.accentSoft, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 7 },
  subtitle: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginTop: 6 },
  content: { paddingBottom: spacing.xl, gap: 12 },
  totalCard: {
    backgroundColor: colors.surface,
    borderRadius: 15,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  totalAmount: { color: colors.text, fontSize: 21, fontWeight: '800' },
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: 17,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 5,
  },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 5 },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 7 },
  input: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 14,
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginVertical: 4 },
  choice: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  choiceActive: { backgroundColor: colors.surfaceMuted, borderColor: colors.accent },
  choiceText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  choiceTextActive: { color: colors.accent },
  linkedHint: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: 10,
    padding: 11,
    marginVertical: 5,
  },
  linkedHintText: { color: colors.accent, fontSize: 12, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9, marginTop: 9 },
  primaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 15,
    paddingVertical: 12,
    minWidth: 140,
    alignItems: 'center',
  },
  primaryButtonText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  cancelButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13, textAlign: 'center' },
  disabled: { opacity: 0.6 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  goalCard: {
    backgroundColor: colors.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 9,
  },
  goalTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  goalHeading: { flex: 1, gap: 4 },
  goalName: { color: colors.text, fontSize: 15, fontWeight: '800' },
  goalActions: { alignItems: 'flex-end', gap: 7 },
  link: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  deleteText: { color: colors.danger, fontSize: 12, fontWeight: '700' },
  progressTrack: {
    height: 9,
    borderRadius: 20,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 20, backgroundColor: colors.accent },
  goalBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  goalAmount: { color: colors.text, fontSize: 12, fontWeight: '700', flex: 1 },
  progressLabel: { color: colors.accent, fontSize: 13, fontWeight: '800' },
  muted: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 15,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 5 },
  loader: { padding: spacing.lg },
  errorCard: { backgroundColor: '#FCE8E6', borderRadius: 12, padding: 12 },
  errorText: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  dismiss: { color: colors.accent, fontWeight: '800', marginTop: 7 },
});
