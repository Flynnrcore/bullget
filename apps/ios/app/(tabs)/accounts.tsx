import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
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

type Account = {
  id: string;
  name: string;
  currency: string;
  balance: number;
  visibility: 'shared' | 'private';
  is_archived: boolean;
};
type Category = { id: string; name: string; kind: 'income' | 'expense' };
type Operation = {
  id: string;
  account_id: string;
  transfer_to_account_id: string | null;
  kind: 'income' | 'expense' | 'transfer';
  amount: number;
  currency: string;
  description: string | null;
  occurred_at: string;
  category: { id: string; name: string } | null;
};
type Mode = 'accounts' | 'operations';
type EntryKind = 'income' | 'expense' | 'transfer';

const PAGE_SIZE = 20;
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumFractionDigits: 2 }).format(
    amount,
  );
const dateLabel = (value: string) => new Date(value).toLocaleDateString('ru-RU');
const todayInput = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export default function AccountsScreen() {
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [mode, setMode] = useState<Mode>('accounts');
  const [entryKind, setEntryKind] = useState<EntryKind>('expense');
  const [showEntry, setShowEntry] = useState(false);
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canManageAccounts, setCanManageAccounts] = useState(false);
  const [accountName, setAccountName] = useState('');
  const [initialBalance, setInitialBalance] = useState('0');
  const [accountVisibility, setAccountVisibility] = useState<'shared' | 'private'>('shared');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [occurredAt, setOccurredAt] = useState(todayInput);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  const activeAccounts = useMemo(() => accounts.filter((item) => !item.is_archived), [accounts]);
  const archivedAccounts = useMemo(() => accounts.filter((item) => item.is_archived), [accounts]);
  const selectedAccount =
    activeAccounts.find((item) => item.id === selectedAccountId) ?? activeAccounts[0];
  const destinations = activeAccounts.filter(
    (item) =>
      item.id !== selectedAccount?.id &&
      item.currency === selectedAccount?.currency &&
      item.visibility === selectedAccount?.visibility,
  );
  const filteredCategories = categories.filter((item) => item.kind === entryKind);

  const loadData = useCallback(async () => {
    if (!activeHouseholdId) {
      setAccounts([]);
      setOperations([]);
      setLoading(false);
      return;
    }
    setError(null);
    const [accountResult, categoryResult, permissionResult] = await Promise.all([
      supabase
        .from('accounts')
        .select('id, name, currency, balance, visibility, is_archived')
        .eq('household_id', activeHouseholdId)
        .order('created_at', { ascending: true }),
      supabase
        .from('categories')
        .select('id, name, kind')
        .or(`household_id.is.null,household_id.eq.${activeHouseholdId}`)
        .order('name'),
      user
        ? supabase
            .from('household_members')
            .select('role, can_manage_accounts')
            .eq('household_id', activeHouseholdId)
            .eq('user_id', user.id)
            .single()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (accountResult.error) throw accountResult.error;
    if (categoryResult.error) throw categoryResult.error;
    setAccounts((accountResult.data ?? []) as Account[]);
    setCategories((categoryResult.data ?? []) as Category[]);
    setCanManageAccounts(
      !permissionResult.error &&
        (permissionResult.data?.role === 'owner' ||
          permissionResult.data?.can_manage_accounts === true),
    );
    setSelectedAccountId((current) =>
      current && accountResult.data?.some((item) => item.id === current && !item.is_archived)
        ? current
        : (accountResult.data?.find((item) => !item.is_archived)?.id ?? ''),
    );
    const from = page * PAGE_SIZE;
    let query = supabase
      .from('transactions')
      .select(
        'id, account_id, transfer_to_account_id, kind, amount, currency, description, occurred_at, category:categories(id, name)',
        { count: 'exact' },
      )
      .eq('household_id', activeHouseholdId)
      .order('occurred_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (search.trim()) query = query.ilike('description', `%${search.trim()}%`);
    const result = await query;
    if (result.error) throw result.error;
    setOperations((result.data ?? []) as unknown as Operation[]);
    setTotalCount(result.count ?? 0);
    setLoading(false);
  }, [activeHouseholdId, user, page, search]);

  useEffect(() => {
    let active = true;
    // The loader synchronizes React state with the asynchronous Supabase request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData().catch((caught: unknown) => {
      if (!active) return;
      setError(getMobileErrorMessage(caught));
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await loadData();
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setRefreshing(false);
    }
  };

  const resetEntry = () => {
    setAmount('');
    setDescription('');
    setCategoryId('');
    setOccurredAt(todayInput());
    setEntryKind('expense');
    setShowEntry(false);
  };

  const createAccount = async () => {
    if (!user || !activeHouseholdId) return;
    const balance = Number(initialBalance);
    if (!accountName.trim() || !Number.isFinite(balance) || balance < 0) {
      setError('Укажите название счёта и корректный начальный баланс.');
      return;
    }
    if (!canManageAccounts) {
      setError('У вас нет права создавать счета в этом бюджете.');
      return;
    }
    setSaving(true);
    setError(null);
    const { error: insertError } = await supabase.from('accounts').insert({
      household_id: activeHouseholdId,
      owner_user_id: user.id,
      name: accountName.trim(),
      currency: 'RUB',
      balance,
      visibility: accountVisibility,
    });
    setSaving(false);
    if (insertError) {
      setError(getMobileErrorMessage(insertError));
      return;
    }
    setAccountName('');
    setInitialBalance('0');
    setShowAccountForm(false);
    await refresh();
  };

  const saveAccount = async () => {
    if (!editingAccount || !accountName.trim()) {
      setError('Укажите название счёта.');
      return;
    }
    setSaving(true);
    setError(null);
    if (editingAccount.visibility === 'shared' && accountVisibility === 'private') {
      const [tx, recurring] = await Promise.all([
        supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .or(`account_id.eq.${editingAccount.id},transfer_to_account_id.eq.${editingAccount.id}`)
          .eq('visibility', 'shared'),
        supabase
          .from('recurring_transactions')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', editingAccount.id)
          .eq('visibility', 'shared'),
      ]);
      if (tx.error || recurring.error) {
        setSaving(false);
        setError(getMobileErrorMessage(tx.error ?? recurring.error));
        return;
      }
      if ((tx.count ?? 0) > 0 || (recurring.count ?? 0) > 0) {
        setSaving(false);
        setError('Сначала сделайте личными общие операции и регулярные платежи этого счёта.');
        return;
      }
    }
    const { error: updateError } = await supabase
      .from('accounts')
      .update({ name: accountName.trim(), visibility: accountVisibility })
      .eq('id', editingAccount.id);
    setSaving(false);
    if (updateError) {
      setError(getMobileErrorMessage(updateError));
      return;
    }
    setEditingAccount(null);
    await refresh();
  };

  const toggleArchive = (account: Account) => {
    const next = !account.is_archived;
    Alert.alert(
      next ? 'Архивировать счёт?' : 'Восстановить счёт?',
      next
        ? 'Счёт исчезнет из активного списка. История и баланс сохранятся.'
        : 'Счёт снова появится в активном списке.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: next ? 'В архив' : 'Восстановить',
          style: next ? 'destructive' : 'default',
          onPress: async () => {
            setSaving(true);
            const { error: updateError } = await supabase
              .from('accounts')
              .update({ is_archived: next })
              .eq('id', account.id);
            setSaving(false);
            if (updateError) setError(getMobileErrorMessage(updateError));
            else {
              setEditingAccount(null);
              await refresh();
            }
          },
        },
      ],
    );
  };

  const createOperation = async () => {
    if (!user || !activeHouseholdId || !selectedAccount) {
      setError('Сначала создайте или выберите счёт.');
      return;
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Укажите сумму больше нуля.');
      return;
    }
    const destination =
      entryKind === 'transfer'
        ? activeAccounts.find((item) => item.id === destinationAccountId)
        : null;
    if (
      entryKind === 'transfer' &&
      (!destination ||
        destination.id === selectedAccount.id ||
        destination.currency !== selectedAccount.currency ||
        destination.visibility !== selectedAccount.visibility)
    ) {
      setError('Для перевода выберите другой счёт с такой же валютой и уровнем доступа.');
      return;
    }
    const date = new Date(`${occurredAt}T12:00:00`);
    if (Number.isNaN(date.getTime())) {
      setError('Проверьте дату операции. Формат: ГГГГ-ММ-ДД.');
      return;
    }
    setSaving(true);
    setError(null);
    const { error: insertError } = await supabase.from('transactions').insert({
      household_id: activeHouseholdId,
      account_id: selectedAccount.id,
      transfer_to_account_id: destination?.id ?? null,
      category_id: entryKind === 'transfer' ? null : categoryId || null,
      created_by: user.id,
      kind: entryKind,
      visibility: selectedAccount.visibility,
      amount: numericAmount,
      currency: selectedAccount.currency,
      description: description.trim() || null,
      occurred_at: date.toISOString(),
    });
    setSaving(false);
    if (insertError) {
      setError(getMobileErrorMessage(insertError));
      return;
    }
    resetEntry();
    await refresh();
  };

  const deleteOperation = (operation: Operation) => {
    Alert.alert(
      'Удалить операцию?',
      'Баланс счёта будет пересчитан автоматически. Удалённую операцию нельзя восстановить.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            const { error: deleteError } = await supabase
              .from('transactions')
              .delete()
              .eq('id', operation.id);
            if (deleteError) setError(getMobileErrorMessage(deleteError));
            else await refresh();
          },
        },
      ],
    );
  };

  const pageCount = Math.ceil(totalCount / PAGE_SIZE);

  if (loading && accounts.length === 0) {
    return (
      <Page>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.muted}>Загружаем счета и операции…</Text>
        </View>
      </Page>
    );
  }

  return (
    <Page scroll={false}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>ФИНАНСЫ</Text>
        <Text style={styles.title}>Счета и операции</Text>
        <Text style={styles.subtitle}>Управляйте счетами и движением денег</Text>
      </View>
      <View style={styles.tabs}>
        <Pressable
          onPress={() => setMode('accounts')}
          style={[styles.tab, mode === 'accounts' && styles.activeTab]}
        >
          <Text style={[styles.tabText, mode === 'accounts' && styles.activeTabText]}>Счета</Text>
        </Pressable>
        <Pressable
          onPress={() => setMode('operations')}
          style={[styles.tab, mode === 'operations' && styles.activeTab]}
        >
          <Text style={[styles.tabText, mode === 'operations' && styles.activeTabText]}>
            Операции
          </Text>
        </Pressable>
      </View>
      {error ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => setError(null)}>
            <Text style={styles.dismiss}>Закрыть</Text>
          </Pressable>
        </View>
      ) : null}
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {mode === 'accounts' ? (
          <>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Активные счета · {activeAccounts.length}</Text>
              <Pressable
                onPress={() => {
                  setAccountName('');
                  setInitialBalance('0');
                  setAccountVisibility('shared');
                  setShowAccountForm(true);
                }}
                disabled={!canManageAccounts}
              >
                <Text style={[styles.link, !canManageAccounts && styles.disabled]}>
                  ＋ Добавить
                </Text>
              </Pressable>
            </View>
            {activeAccounts.length ? (
              activeAccounts.map((account) => (
                <Pressable
                  key={account.id}
                  style={styles.accountCard}
                  onPress={() => {
                    setEditingAccount(account);
                    setAccountName(account.name);
                    setAccountVisibility(account.visibility);
                  }}
                >
                  <View style={styles.accountTop}>
                    <Text style={styles.accountName}>{account.name}</Text>
                    <Text style={styles.chevron}>›</Text>
                  </View>
                  <Text style={styles.accountBalance}>
                    {money(Number(account.balance), account.currency)}
                  </Text>
                  <View style={styles.pills}>
                    <Text style={styles.pill}>
                      {account.visibility === 'private' ? 'Личный' : 'Общий'}
                    </Text>
                    <Text style={styles.currency}>{account.currency}</Text>
                  </View>
                </Pressable>
              ))
            ) : (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Счетов пока нет</Text>
                <Text style={styles.muted}>
                  Создайте первый счёт, чтобы записывать доходы и расходы.
                </Text>
              </View>
            )}
            {archivedAccounts.length ? (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Архив · {archivedAccounts.length}</Text>
              </View>
            ) : null}
            {archivedAccounts.map((account) => (
              <Pressable
                key={account.id}
                style={[styles.accountCard, styles.archived]}
                onPress={() => {
                  setEditingAccount(account);
                  setAccountName(account.name);
                  setAccountVisibility(account.visibility);
                }}
              >
                <Text style={styles.accountName}>{account.name}</Text>
                <Text style={styles.accountBalance}>
                  {money(Number(account.balance), account.currency)}
                </Text>
                <Text style={styles.pill}>В архиве</Text>
              </Pressable>
            ))}
            <Pressable
              style={styles.primaryButton}
              onPress={() => setShowEntry(true)}
              disabled={!activeAccounts.length}
            >
              <Text style={styles.primaryButtonText}>＋ Новая операция</Text>
            </Pressable>
            {!canManageAccounts ? (
              <Text style={styles.permissionHint}>
                Создавать и настраивать счета может владелец бюджета или участник с соответствующим
                правом.
              </Text>
            ) : null}
          </>
        ) : (
          <>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>История операций</Text>
              <Text style={styles.muted}>{totalCount} всего</Text>
            </View>
            <TextInput
              value={search}
              onChangeText={(value) => {
                setSearch(value);
                setPage(0);
              }}
              placeholder="Поиск по описанию"
              placeholderTextColor={colors.textSecondary}
              style={styles.input}
            />
            <Pressable
              style={styles.primaryButton}
              onPress={() => setShowEntry(true)}
              disabled={!activeAccounts.length}
            >
              <Text style={styles.primaryButtonText}>＋ Добавить операцию</Text>
            </Pressable>
            {operations.length ? (
              operations.map((item) => {
                const account = accounts.find((value) => value.id === item.account_id);
                const destination = accounts.find(
                  (value) => value.id === item.transfer_to_account_id,
                );
                return (
                  <View key={item.id} style={styles.operationCard}>
                    <View style={styles.operationMain}>
                      <Text style={styles.operationTitle}>
                        {item.description?.trim() ||
                          item.category?.name ||
                          (item.kind === 'income'
                            ? 'Доход'
                            : item.kind === 'transfer'
                              ? 'Перевод'
                              : 'Расход')}
                      </Text>
                      <Text style={styles.muted}>
                        {account?.name ?? 'Счёт'}
                        {destination ? ` → ${destination.name}` : ''} ·{' '}
                        {dateLabel(item.occurred_at)}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.operationAmount,
                        item.kind === 'income'
                          ? styles.income
                          : item.kind === 'expense'
                            ? styles.expense
                            : null,
                      ]}
                    >
                      {item.kind === 'income' ? '+' : item.kind === 'expense' ? '−' : ''}
                      {money(Number(item.amount), item.currency)}
                    </Text>
                    <Pressable onPress={() => deleteOperation(item)} style={styles.deleteButton}>
                      <Text style={styles.deleteText}>Удалить</Text>
                    </Pressable>
                  </View>
                );
              })
            ) : (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Операций пока нет</Text>
                <Text style={styles.muted}>Добавьте доход, расход или перевод между счетами.</Text>
              </View>
            )}
            <View style={styles.pagination}>
              <Pressable
                disabled={page === 0}
                onPress={() => setPage((value) => Math.max(0, value - 1))}
              >
                <Text style={[styles.link, page === 0 && styles.disabled]}>← Назад</Text>
              </Pressable>
              <Text style={styles.muted}>
                {pageCount ? page + 1 : 0} / {pageCount}
              </Text>
              <Pressable
                disabled={page + 1 >= pageCount}
                onPress={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
              >
                <Text style={[styles.link, page + 1 >= pageCount && styles.disabled]}>
                  Вперёд →
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>

      <Modal
        visible={showAccountForm}
        animationType="slide"
        transparent
        onRequestClose={() => setShowAccountForm(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalKeyboard}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.modalScroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Новый счёт</Text>
                <Text style={styles.label}>Название</Text>
                <TextInput
                  value={accountName}
                  onChangeText={setAccountName}
                  placeholder="Например, Основная карта"
                  maxLength={80}
                  style={styles.input}
                />
                <Text style={styles.label}>Начальный баланс, ₽</Text>
                <TextInput
                  value={initialBalance}
                  onChangeText={setInitialBalance}
                  keyboardType="decimal-pad"
                  style={styles.input}
                />
                <Text style={styles.label}>Видимость</Text>
                <View style={styles.choiceRow}>
                  <Choice
                    active={accountVisibility === 'shared'}
                    label="Общий"
                    onPress={() => setAccountVisibility('shared')}
                  />
                  <Choice
                    active={accountVisibility === 'private'}
                    label="Личный"
                    onPress={() => setAccountVisibility('private')}
                  />
                </View>
                <ModalActions
                  busy={saving}
                  onCancel={() => setShowAccountForm(false)}
                  onSave={() => void createAccount()}
                  saveLabel="Создать счёт"
                />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={!!editingAccount}
        animationType="slide"
        transparent
        onRequestClose={() => setEditingAccount(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalKeyboard}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.modalScroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Настройки счёта</Text>
                <Text style={styles.label}>Название</Text>
                <TextInput
                  value={accountName}
                  onChangeText={setAccountName}
                  maxLength={80}
                  style={styles.input}
                />
                <Text style={styles.label}>Видимость</Text>
                <View style={styles.choiceRow}>
                  <Choice
                    active={accountVisibility === 'shared'}
                    label="Общий"
                    onPress={() => setAccountVisibility('shared')}
                  />
                  <Choice
                    active={accountVisibility === 'private'}
                    label="Личный"
                    onPress={() => setAccountVisibility('private')}
                  />
                </View>
                <Text style={styles.hint}>
                  Баланс и валюта не редактируются вручную. Баланс пересчитывается по истории
                  операций.
                </Text>
                {editingAccount ? (
                  <Pressable
                    style={styles.archiveButton}
                    onPress={() => toggleArchive(editingAccount)}
                  >
                    <Text style={styles.deleteText}>
                      {editingAccount.is_archived ? 'Восстановить счёт' : 'В архив'}
                    </Text>
                  </Pressable>
                ) : null}
                <ModalActions
                  busy={saving}
                  onCancel={() => setEditingAccount(null)}
                  onSave={() => void saveAccount()}
                  saveLabel="Сохранить"
                />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={showEntry} animationType="slide" transparent onRequestClose={resetEntry}>
        <KeyboardAvoidingView
          style={styles.modalKeyboard}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalBackdrop}>
            <ScrollView
              contentContainerStyle={styles.modalScroll}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            >
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Новая операция</Text>
                <View style={styles.choiceRow}>
                  <Choice
                    active={entryKind === 'expense'}
                    label="Расход"
                    onPress={() => {
                      setEntryKind('expense');
                      setCategoryId('');
                    }}
                  />
                  <Choice
                    active={entryKind === 'income'}
                    label="Доход"
                    onPress={() => {
                      setEntryKind('income');
                      setCategoryId('');
                    }}
                  />
                  <Choice
                    active={entryKind === 'transfer'}
                    label="Перевод"
                    onPress={() => {
                      setEntryKind('transfer');
                      setCategoryId('');
                    }}
                  />
                </View>
                <Text style={styles.label}>Со счёта</Text>
                <View style={styles.choiceColumn}>
                  {activeAccounts.map((account) => (
                    <Choice
                      key={account.id}
                      active={selectedAccount?.id === account.id}
                      label={account.name}
                      onPress={() => setSelectedAccountId(account.id)}
                    />
                  ))}
                </View>
                {entryKind === 'transfer' ? (
                  <>
                    <Text style={styles.label}>На счёт</Text>
                    <View style={styles.choiceColumn}>
                      {destinations.map((account) => (
                        <Choice
                          key={account.id}
                          active={destinationAccountId === account.id}
                          label={account.name}
                          onPress={() => setDestinationAccountId(account.id)}
                        />
                      ))}
                    </View>
                    {destinations.length === 0 ? (
                      <Text style={styles.hint}>
                        Нет другого счёта с такой же валютой и видимостью.
                      </Text>
                    ) : null}
                  </>
                ) : null}
                <Text style={styles.label}>Сумма</Text>
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  style={styles.input}
                />
                {entryKind !== 'transfer' ? (
                  <>
                    <Text style={styles.label}>Категория</Text>
                    <View style={styles.choiceColumn}>
                      <Choice
                        active={!categoryId}
                        label="Без категории"
                        onPress={() => setCategoryId('')}
                      />
                      {filteredCategories.map((item) => (
                        <Choice
                          key={item.id}
                          active={categoryId === item.id}
                          label={item.name}
                          onPress={() => setCategoryId(item.id)}
                        />
                      ))}
                    </View>
                  </>
                ) : null}
                <Text style={styles.label}>Описание</Text>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  maxLength={500}
                  placeholder="Например, Продукты"
                  style={styles.input}
                />
                <Text style={styles.label}>Дата операции (ГГГГ-ММ-ДД)</Text>
                <TextInput
                  value={occurredAt}
                  onChangeText={setOccurredAt}
                  placeholder="2027-01-02"
                  style={styles.input}
                />
                <ModalActions
                  busy={saving}
                  onCancel={resetEntry}
                  onSave={() => void createOperation()}
                  saveLabel={entryKind === 'transfer' ? 'Перевести' : 'Добавить'}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
function ModalActions({
  busy,
  onCancel,
  onSave,
  saveLabel,
}: {
  busy: boolean;
  onCancel: () => void;
  onSave: () => void;
  saveLabel: string;
}) {
  return (
    <View style={styles.modalActions}>
      <Pressable onPress={onCancel} disabled={busy} style={styles.cancelButton}>
        <Text style={styles.cancelText}>Отмена</Text>
      </Pressable>
      <Pressable onPress={onSave} disabled={busy} style={styles.primaryButton}>
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.primaryButtonText}>{saveLabel}</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingBottom: spacing.md },
  eyebrow: { color: colors.accentSoft, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 7 },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 6 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 13,
    padding: 4,
    marginBottom: 14,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 10 },
  activeTab: { backgroundColor: colors.surface },
  tabText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  activeTabText: { color: colors.accent },
  content: { paddingBottom: spacing.xl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 12,
  },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  link: { color: colors.accent, fontSize: 13, fontWeight: '800' },
  disabled: { opacity: 0.35 },
  accountCard: {
    backgroundColor: colors.surface,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: 10,
  },
  archived: { opacity: 0.65 },
  accountTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  accountName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  chevron: { color: colors.textSecondary, fontSize: 24 },
  accountBalance: { color: colors.text, fontSize: 23, fontWeight: '800', marginTop: 12 },
  pills: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  pill: {
    color: colors.accent,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
    fontSize: 11,
    fontWeight: '700',
  },
  currency: { color: colors.textSecondary, fontSize: 11 },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 6 },
  muted: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  primaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  permissionHint: { color: colors.textSecondary, fontSize: 12, lineHeight: 18, marginTop: 12 },
  operationCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 9,
  },
  operationMain: { gap: 5, marginBottom: 10 },
  operationTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  operationAmount: { color: colors.text, fontSize: 15, fontWeight: '800' },
  income: { color: '#287A55' },
  expense: { color: '#B54735' },
  deleteButton: { alignSelf: 'flex-end', paddingVertical: 5, paddingHorizontal: 8 },
  deleteText: { color: colors.danger, fontSize: 12, fontWeight: '700' },
  pagination: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
  },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    color: colors.text,
    fontSize: 14,
    marginBottom: 12,
  },
  errorCard: { backgroundColor: '#FCE8E6', borderRadius: 12, padding: 12, marginBottom: 10 },
  errorText: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  dismiss: { color: colors.accent, fontWeight: '800', marginTop: 7 },
  modalKeyboard: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.42)', justifyContent: 'flex-end' },
  modalScroll: { flexGrow: 1, justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    gap: 5,
  },
  modalTitle: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 12 },
  label: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
    marginBottom: 4,
  },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  choiceColumn: { gap: 7, marginBottom: 8 },
  choice: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  choiceActive: { backgroundColor: colors.surfaceMuted, borderColor: colors.accent },
  choiceText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  choiceTextActive: { color: colors.accent },
  hint: { color: colors.textSecondary, fontSize: 12, lineHeight: 18, marginBottom: 8 },
  archiveButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginTop: 8,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
    marginTop: 12,
    paddingBottom: 12,
  },
  cancelButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13, textAlign: 'center' },
});
