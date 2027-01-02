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
import { useRouter } from 'expo-router';
import { Page } from '@/components/Page';
import { supabase } from '@/lib/supabase';
import { getMobileErrorMessage } from '@/lib/getErrorMessage';
import { useActiveHousehold } from '@/providers/ActiveHouseholdProvider';
import { useAuth } from '@/providers/AuthProvider';
import { colors, spacing } from '@/theme';

type Kind = 'income' | 'expense';
type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
type Account = { id: string; name: string; currency: string; visibility: 'shared' | 'private' };
type Category = { id: string; name: string; kind: Kind };
type RecurringItem = {
  id: string;
  account_id: string;
  category_id: string | null;
  created_by: string;
  visibility: 'shared' | 'private';
  kind: Kind;
  amount: number;
  currency: string;
  description: string | null;
  frequency: Frequency;
  next_occurrence: string;
  is_active: boolean;
  last_error: string | null;
};
type FormState = {
  kind: Kind;
  accountId: string;
  categoryId: string;
  amount: string;
  description: string;
  frequency: Frequency;
  nextOccurrence: string;
};
const frequencyLabels: Record<Frequency, string> = {
  daily: 'Каждый день',
  weekly: 'Каждую неделю',
  monthly: 'Каждый месяц',
  yearly: 'Каждый год',
};
const todayInput = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const emptyForm = (accountId = ''): FormState => ({
  kind: 'expense',
  accountId,
  categoryId: '',
  amount: '',
  description: '',
  frequency: 'monthly',
  nextOccurrence: todayInput(),
});
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
const errorMessage = (error: unknown) => {
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : String(error ?? '');
  if (/not allowed|permission|forbidden/i.test(message))
    return 'Недостаточно прав для этого действия.';
  if (/not found/i.test(message)) return 'Расписание не найдено или больше недоступно.';
  if (/paused/i.test(message)) return 'Сначала возобновите расписание.';
  if (/unavailable or archived/i.test(message))
    return 'Связанный счёт недоступен или находится в архиве.';
  if (/next occurrence.*not|not.*due/i.test(message))
    return 'Дата следующей операции ещё не наступила.';
  return getMobileErrorMessage(error);
};

export default function RecurringScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<RecurringItem[]>([]);
  const [isHouseholdOwner, setIsHouseholdOwner] = useState(false);
  const [form, setForm] = useState<FormState>(() => emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const loadData = useCallback(async () => {
    if (!activeHouseholdId || !user) {
      setAccounts([]);
      setCategories([]);
      setItems([]);
      setIsHouseholdOwner(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const [membershipResult, accountResult, categoryResult, recurringResult] = await Promise.all([
      supabase
        .from('household_members')
        .select('role')
        .eq('household_id', activeHouseholdId)
        .eq('user_id', user.id)
        .single(),
      supabase
        .from('accounts')
        .select('id, name, currency, visibility')
        .eq('household_id', activeHouseholdId)
        .eq('is_archived', false)
        .order('created_at', { ascending: true }),
      supabase
        .from('categories')
        .select('id, name, kind')
        .or(`household_id.is.null,household_id.eq.${activeHouseholdId}`)
        .order('name'),
      supabase
        .from('recurring_transactions')
        .select(
          'id, account_id, category_id, created_by, visibility, kind, amount, currency, description, frequency, next_occurrence, is_active, last_error',
        )
        .eq('household_id', activeHouseholdId)
        .order('next_occurrence', { ascending: true }),
    ]);
    if (membershipResult.error) throw membershipResult.error;
    if (accountResult.error) throw accountResult.error;
    if (categoryResult.error) throw categoryResult.error;
    if (recurringResult.error) throw recurringResult.error;
    setIsHouseholdOwner(membershipResult.data.role === 'owner');
    setAccounts((accountResult.data ?? []) as Account[]);
    setCategories((categoryResult.data ?? []) as Category[]);
    setItems((recurringResult.data ?? []) as RecurringItem[]);
    setForm((current) => ({
      ...current,
      accountId:
        current.accountId && accountResult.data?.some((item) => item.id === current.accountId)
          ? current.accountId
          : (accountResult.data?.[0]?.id ?? ''),
    }));
    setLoading(false);
  }, [activeHouseholdId, user]);

  useEffect(() => {
    let active = true;
    // The async loader owns loading and result state; updates follow the Supabase response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData().catch((caught: unknown) => {
      if (active) {
        setError(errorMessage(caught));
        setLoading(false);
      }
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
      setError(errorMessage(caught));
    } finally {
      setRefreshing(false);
    }
  }, [loadData]);

  const updateForm = (patch: Partial<FormState>) =>
    setForm((current) => ({ ...current, ...patch }));
  const selectedAccount = accounts.find((item) => item.id === form.accountId);
  const filteredCategories = categories.filter((item) => item.kind === form.kind);
  const today = todayInput();
  const orderedItems = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          Number(b.is_active) - Number(a.is_active) ||
          a.next_occurrence.localeCompare(b.next_occurrence),
      ),
    [items],
  );

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyForm(accounts[0]?.id ?? ''));
    setError(null);
    setNotice(null);
  };

  const save = async () => {
    const value = Number(form.amount.replace(',', '.'));
    if (
      !user ||
      !activeHouseholdId ||
      !selectedAccount ||
      !Number.isFinite(value) ||
      value <= 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(form.nextOccurrence)
    ) {
      setError('Выберите счёт, укажите сумму больше нуля и корректную дату.');
      return;
    }
    const category = categories.find(
      (item) => item.id === form.categoryId && item.kind === form.kind,
    );
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        account_id: selectedAccount.id,
        category_id: category?.id ?? null,
        kind: form.kind,
        visibility: selectedAccount.visibility,
        amount: value,
        currency: selectedAccount.currency,
        description: form.description.trim() || null,
        frequency: form.frequency,
        next_occurrence: form.nextOccurrence,
      };
      const result = editingId
        ? await supabase.from('recurring_transactions').update(payload).eq('id', editingId)
        : await supabase.from('recurring_transactions').insert({
            ...payload,
            household_id: activeHouseholdId,
            created_by: user.id,
          });
      if (result.error) throw result.error;
      resetForm();
      setNotice(editingId ? 'Расписание обновлено.' : 'Расписание создано.');
      setRevision((value) => value + 1);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const edit = (item: RecurringItem) => {
    setEditingId(item.id);
    setForm({
      kind: item.kind,
      accountId: item.account_id,
      categoryId: item.category_id ?? '',
      amount: String(item.amount),
      description: item.description ?? '',
      frequency: item.frequency,
      nextOccurrence: item.next_occurrence,
    });
    setError(null);
    setNotice(null);
  };

  const canManage = (item: RecurringItem) =>
    item.created_by === user?.id || (isHouseholdOwner && item.visibility === 'shared');

  const remove = (item: RecurringItem) => {
    Alert.alert(
      'Удалить расписание?',
      'Новые операции больше не будут создаваться. Уже проведённые операции останутся в истории.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const { error: deleteError } = await supabase
                .from('recurring_transactions')
                .delete()
                .eq('id', item.id);
              if (deleteError) {
                setError(errorMessage(deleteError));
                return;
              }
              if (editingId === item.id) resetForm();
              setRevision((value) => value + 1);
            })();
          },
        },
      ],
    );
  };

  const toggle = async (item: RecurringItem) => {
    setError(null);
    const { error: updateError } = await supabase
      .from('recurring_transactions')
      .update({ is_active: !item.is_active })
      .eq('id', item.id);
    if (updateError) {
      setError(errorMessage(updateError));
      return;
    }
    setNotice(item.is_active ? 'Расписание приостановлено.' : 'Расписание возобновлено.');
    setRevision((value) => value + 1);
  };

  const process = async (item: RecurringItem) => {
    setProcessingId(item.id);
    setError(null);
    setNotice(null);
    try {
      const { data, error: processError } = await supabase.rpc('process_recurring_transaction', {
        target_id: item.id,
      });
      if (processError) throw processError;
      const result = (Array.isArray(data) ? data[0] : data) as { processed?: boolean } | null;
      if (!result?.processed) {
        setNotice('Срок операции ещё не наступил. Расписание оставлено без изменений.');
        return;
      }
      setNotice('Операция проведена, баланс счёта обновлён.');
      setRevision((value) => value + 1);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <Page>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backText}>‹ Назад</Text>
        </Pressable>
        <Text style={styles.eyebrow}>ПЛАНИРОВАНИЕ</Text>
        <Text style={styles.title}>Регулярные операции</Text>
        <Text style={styles.subtitle}>
          Платежи и поступления по расписанию. Сроки обрабатываются сервером автоматически каждый
          час.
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
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}

        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>
            {editingId ? 'Изменить расписание' : 'Новое расписание'}
          </Text>
          <View style={styles.choices}>
            <Choice
              active={form.kind === 'expense'}
              label="Расход"
              onPress={() => updateForm({ kind: 'expense', categoryId: '' })}
            />
            <Choice
              active={form.kind === 'income'}
              label="Доход"
              onPress={() => updateForm({ kind: 'income', categoryId: '' })}
            />
          </View>
          <Text style={styles.label}>Счёт</Text>
          <View style={styles.choices}>
            {accounts.map((account) => (
              <Choice
                key={account.id}
                active={form.accountId === account.id}
                label={`${account.name} · ${account.currency}`}
                onPress={() => updateForm({ accountId: account.id })}
              />
            ))}
          </View>
          {accounts.length === 0 ? (
            <Text style={styles.muted}>Для регулярных операций нужен активный счёт.</Text>
          ) : null}
          <Text style={styles.label}>Категория</Text>
          <View style={styles.choices}>
            <Choice
              active={!form.categoryId}
              label="Без категории"
              onPress={() => updateForm({ categoryId: '' })}
            />
            {filteredCategories.map((category) => (
              <Choice
                key={category.id}
                active={form.categoryId === category.id}
                label={category.name}
                onPress={() => updateForm({ categoryId: category.id })}
              />
            ))}
          </View>
          <Text style={styles.label}>
            Сумма {selectedAccount ? `· ${selectedAccount.currency}` : ''}
          </Text>
          <TextInput
            value={form.amount}
            onChangeText={(amount) => updateForm({ amount })}
            keyboardType="decimal-pad"
            placeholder="0,00"
            style={styles.input}
          />
          <Text style={styles.label}>Периодичность</Text>
          <View style={styles.choices}>
            {(Object.keys(frequencyLabels) as Frequency[]).map((frequency) => (
              <Choice
                key={frequency}
                active={form.frequency === frequency}
                label={frequencyLabels[frequency]}
                onPress={() => updateForm({ frequency })}
              />
            ))}
          </View>
          <Text style={styles.label}>Следующая дата · ГГГГ-ММ-ДД</Text>
          <TextInput
            value={form.nextOccurrence}
            onChangeText={(nextOccurrence) => updateForm({ nextOccurrence })}
            placeholder={today}
            maxLength={10}
            style={styles.input}
          />
          <Text style={styles.label}>Описание</Text>
          <TextInput
            value={form.description}
            onChangeText={(description) => updateForm({ description })}
            placeholder="Например, аренда или зарплата"
            maxLength={500}
            style={styles.input}
          />
          <View style={styles.actions}>
            <Pressable
              disabled={saving || accounts.length === 0}
              onPress={() => void save()}
              style={[styles.primaryButton, (saving || accounts.length === 0) && styles.disabled]}
            >
              {saving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  {editingId ? 'Сохранить' : 'Добавить расписание'}
                </Text>
              )}
            </Pressable>
            {editingId ? (
              <Pressable onPress={resetForm} style={styles.cancelButton}>
                <Text style={styles.cancelText}>Отмена</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Ваши расписания</Text>
          <Text style={styles.muted}>{items.length}</Text>
        </View>
        {loading ? (
          <ActivityIndicator color={colors.accent} style={styles.loader} />
        ) : orderedItems.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Регулярных операций пока нет</Text>
            <Text style={styles.muted}>
              Добавьте, например, аренду, подписку или ежемесячную зарплату.
            </Text>
          </View>
        ) : (
          orderedItems.map((item) => {
            const account = accounts.find((entry) => entry.id === item.account_id);
            const category = categories.find((entry) => entry.id === item.category_id);
            const due = item.next_occurrence <= today;
            const manageable = canManage(item);
            return (
              <View key={item.id} style={[styles.itemCard, !item.is_active && styles.pausedCard]}>
                <View style={styles.itemTop}>
                  <View style={styles.itemDetails}>
                    <Text
                      style={[
                        styles.kindLabel,
                        item.kind === 'income' ? styles.incomeLabel : styles.expenseLabel,
                      ]}
                    >
                      {item.kind === 'income' ? 'ДОХОД' : 'РАСХОД'} ·{' '}
                      {item.is_active ? 'АКТИВНО' : 'ПРИОСТАНОВЛЕНО'}
                    </Text>
                    <Text style={styles.itemName}>
                      {item.description || category?.name || 'Регулярная операция'}
                    </Text>
                    <Text style={styles.muted}>
                      {account?.name ?? 'Счёт недоступен'} · {frequencyLabels[item.frequency]}
                    </Text>
                    <Text style={styles.muted}>
                      Следующая дата:{' '}
                      {new Date(`${item.next_occurrence}T00:00:00`).toLocaleDateString('ru-RU')}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.itemAmount,
                      item.kind === 'income' ? styles.incomeLabel : styles.expenseLabel,
                    ]}
                  >
                    {item.kind === 'income' ? '+' : '−'}
                    {money(Number(item.amount), item.currency)}
                  </Text>
                </View>
                {item.last_error ? (
                  <View style={styles.lastError}>
                    <Text style={styles.lastErrorText}>
                      Ошибка автопроведения: {errorMessage(item.last_error)}
                    </Text>
                  </View>
                ) : null}
                {manageable ? (
                  <View style={styles.itemActions}>
                    {item.is_active && due ? (
                      <Pressable
                        disabled={processingId === item.id}
                        onPress={() => void process(item)}
                        style={styles.actionButton}
                      >
                        <Text style={styles.actionText}>
                          {processingId === item.id ? 'Проводим...' : 'Провести'}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable onPress={() => edit(item)} style={styles.actionButton}>
                      <Text style={styles.actionText}>Изменить</Text>
                    </Pressable>
                    <Pressable onPress={() => void toggle(item)} style={styles.actionButton}>
                      <Text style={styles.actionText}>
                        {item.is_active ? 'Приостановить' : 'Возобновить'}
                      </Text>
                    </Pressable>
                    <Pressable onPress={() => remove(item)} style={styles.actionButton}>
                      <Text style={styles.deleteText}>Удалить</Text>
                    </Pressable>
                  </View>
                ) : null}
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
  backButton: { alignSelf: 'flex-start', marginBottom: 16 },
  backText: { color: colors.accent, fontSize: 14, fontWeight: '800' },
  eyebrow: { color: colors.accentSoft, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', marginTop: 7 },
  subtitle: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginTop: 6 },
  content: { paddingBottom: spacing.xl, gap: 12 },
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
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 9, marginTop: 9 },
  primaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 15,
    paddingVertical: 12,
    minWidth: 150,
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
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  itemCard: {
    backgroundColor: colors.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 10,
  },
  pausedCard: { opacity: 0.68 },
  itemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  itemDetails: { flex: 1, gap: 4 },
  kindLabel: { fontSize: 10, fontWeight: '900', letterSpacing: 0.7 },
  incomeLabel: { color: '#287A55' },
  expenseLabel: { color: '#B54735' },
  itemName: { color: colors.text, fontSize: 15, fontWeight: '800' },
  itemAmount: { fontSize: 14, fontWeight: '800', flexShrink: 0 },
  itemActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
  },
  actionButton: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  actionText: { color: colors.accent, fontSize: 11, fontWeight: '800' },
  deleteText: { color: colors.danger, fontSize: 11, fontWeight: '800' },
  lastError: { backgroundColor: '#FCE8E6', borderRadius: 9, padding: 9 },
  lastErrorText: { color: colors.danger, fontSize: 11, lineHeight: 16 },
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
  notice: {
    color: colors.accent,
    backgroundColor: colors.surfaceMuted,
    padding: 11,
    borderRadius: 10,
    fontSize: 12,
    fontWeight: '700',
  },
});
