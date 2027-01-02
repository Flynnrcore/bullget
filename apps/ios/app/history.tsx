import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import { colors, spacing } from '@/theme';

type Mode = 'operations' | 'activity';
type Account = { id: string; name: string };
type Transaction = {
  id: string;
  account_id: string;
  transfer_to_account_id: string | null;
  kind: 'income' | 'expense' | 'transfer';
  amount: number;
  currency: string;
  description: string | null;
  occurred_at: string;
  category: { name: string } | null;
};
type ActivityEntry = {
  id: string;
  entity_type: 'transaction' | 'account' | 'household';
  entity_id: string;
  action: 'created' | 'updated' | 'deleted' | 'archived' | 'restored';
  actor_id: string | null;
  record_owner_id: string | null;
  visibility: 'shared' | 'private';
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  created_at: string;
  actor: { display_name: string | null } | null;
};
const PAGE_SIZE = 20;
const localDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const today = new Date();
const firstOfMonth = localDate(new Date(today.getFullYear(), today.getMonth(), 1));
const isValidDate = (value: string) => {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00`);
  return !Number.isNaN(parsed.getTime()) && localDate(parsed) === value;
};
const dateIso = (value: string) => new Date(`${value}T00:00:00`).toISOString();
const nextDateIso = (value: string) => {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + 1);
  return date.toISOString();
};
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
const dateLabel = (value: string) =>
  new Date(value).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const actionLabels: Record<ActivityEntry['action'], string> = {
  created: 'Создано',
  updated: 'Изменено',
  deleted: 'Удалено',
  archived: 'Перенесено в архив',
  restored: 'Восстановлено из архива',
};
const getString = (value: unknown) => (typeof value === 'string' ? value : '');
const getActivityTitle = (entry: ActivityEntry) => {
  const row = entry.after_data ?? entry.before_data ?? {};
  if (entry.entity_type === 'account') return getString(row.name) || 'Счёт';
  if (entry.entity_type === 'household') return getString(row.name) || 'Бюджет';
  const description = getString(row.description).trim();
  if (description) return description;
  if (row.kind === 'income') return 'Доход';
  if (row.kind === 'expense') return 'Расход';
  if (row.kind === 'transfer') return 'Перевод';
  return 'Операция';
};
const getActivityAmount = (entry: ActivityEntry) => {
  if (entry.entity_type !== 'transaction') return null;
  const row = entry.after_data ?? entry.before_data ?? {};
  const amount = Number(row.amount);
  const currency = getString(row.currency) || 'RUB';
  if (!Number.isFinite(amount)) return null;
  try {
    return money(amount, currency);
  } catch {
    return amount.toLocaleString('ru-RU');
  }
};

export default function HistoryScreen() {
  const router = useRouter();
  const { activeHouseholdId } = useActiveHousehold();
  const [mode, setMode] = useState<Mode>('operations');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [startDate, setStartDate] = useState(firstOfMonth);
  const [endDate, setEndDate] = useState(localDate(today));
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const loadData = useCallback(async () => {
    if (!activeHouseholdId) {
      setAccounts([]);
      setTransactions([]);
      setEntries([]);
      setTotalCount(0);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    if (!isValidDate(startDate) || !isValidDate(endDate) || endDate < startDate) {
      setTransactions([]);
      setEntries([]);
      setTotalCount(0);
      setError('Проверьте даты периода. Используйте формат ГГГГ-ММ-ДД.');
      setLoading(false);
      return;
    }
    const from = dateIso(startDate);
    const until = nextDateIso(endDate);
    if (mode === 'operations') {
      const [accountResult, transactionResult] = await Promise.all([
        supabase.from('accounts').select('id, name').eq('household_id', activeHouseholdId),
        (() => {
          let query = supabase
            .from('transactions')
            .select(
              'id, account_id, transfer_to_account_id, kind, amount, currency, description, occurred_at, category:categories(name)',
              { count: 'exact' },
            )
            .eq('household_id', activeHouseholdId)
            .gte('occurred_at', from)
            .lt('occurred_at', until)
            .order('occurred_at', { ascending: false })
            .order('id', { ascending: false })
            .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
          if (search.trim()) query = query.ilike('description', `%${search.trim()}%`);
          return query;
        })(),
      ]);
      if (accountResult.error) throw accountResult.error;
      if (transactionResult.error) throw transactionResult.error;
      setAccounts((accountResult.data ?? []) as Account[]);
      setTransactions((transactionResult.data ?? []) as unknown as Transaction[]);
      setEntries([]);
      setTotalCount(transactionResult.count ?? 0);
    } else {
      let query = supabase
        .from('finance_activity_log')
        .select(
          'id, entity_type, entity_id, action, actor_id, record_owner_id, visibility, before_data, after_data, created_at, actor:profiles!finance_activity_log_actor_id_fkey(display_name)',
          { count: 'exact' },
        )
        .eq('household_id', activeHouseholdId)
        .gte('created_at', from)
        .lt('created_at', until)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
      const result = await query;
      if (result.error) throw result.error;
      setEntries((result.data ?? []) as unknown as ActivityEntry[]);
      setTransactions([]);
      setTotalCount(result.count ?? 0);
    }
    setLoading(false);
  }, [activeHouseholdId, mode, startDate, endDate, search, page]);

  useEffect(() => {
    let active = true;
    // The async loader owns loading and result state; updates follow the Supabase response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData().catch((caught: unknown) => {
      if (active) {
        setError(getMobileErrorMessage(caught));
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
      setError(getMobileErrorMessage(caught));
    } finally {
      setRefreshing(false);
    }
  }, [loadData]);

  const pageCount = Math.ceil(totalCount / PAGE_SIZE);
  const accountNames = useMemo(
    () => new Map(accounts.map((item) => [item.id, item.name])),
    [accounts],
  );
  const changeFilter = (update: () => void) => {
    setPage(0);
    update();
  };

  return (
    <Page>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backText}>‹ Назад</Text>
        </Pressable>
        <Text style={styles.eyebrow}>ФИНАНСЫ</Text>
        <Text style={styles.title}>История</Text>
        <Text style={styles.subtitle}>Операции и журнал изменений выбранного бюджета.</Text>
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
        <View style={styles.tabs}>
          <Choice
            active={mode === 'operations'}
            label="Операции"
            onPress={() => changeFilter(() => setMode('operations'))}
          />
          <Choice
            active={mode === 'activity'}
            label="Изменения"
            onPress={() => changeFilter(() => setMode('activity'))}
          />
        </View>
        <View style={styles.filterCard}>
          <Text style={styles.filterTitle}>Период</Text>
          <Text style={styles.label}>С</Text>
          <TextInput
            value={startDate}
            onChangeText={(value) => changeFilter(() => setStartDate(value))}
            placeholder="ГГГГ-ММ-ДД"
            maxLength={10}
            style={styles.input}
          />
          <Text style={styles.label}>По</Text>
          <TextInput
            value={endDate}
            onChangeText={(value) => changeFilter(() => setEndDate(value))}
            placeholder="ГГГГ-ММ-ДД"
            maxLength={10}
            style={styles.input}
          />
          {mode === 'operations' ? (
            <>
              <Text style={styles.label}>Поиск по описанию</Text>
              <TextInput
                value={search}
                onChangeText={(value) => changeFilter(() => setSearch(value))}
                placeholder="Например, продукты"
                style={styles.input}
              />
            </>
          ) : null}
          <Text style={styles.muted}>
            Даты вводятся в формате ГГГГ-ММ-ДД. Найдено: {totalCount}
          </Text>
        </View>
        {error ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => setError(null)}>
              <Text style={styles.dismiss}>Скрыть</Text>
            </Pressable>
          </View>
        ) : null}
        {loading ? (
          <ActivityIndicator color={colors.accent} style={styles.loader} />
        ) : mode === 'operations' ? (
          transactions.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>Операций нет</Text>
              <Text style={styles.muted}>За выбранный период операций не найдено.</Text>
            </View>
          ) : (
            transactions.map((item) => {
              const account = accountNames.get(item.account_id) ?? 'Счёт';
              const destination = item.transfer_to_account_id
                ? accountNames.get(item.transfer_to_account_id)
                : null;
              return (
                <View key={item.id} style={styles.itemCard}>
                  <View style={styles.itemTop}>
                    <View style={styles.itemDetails}>
                      <Text style={styles.itemTitle}>
                        {item.description?.trim() ||
                          item.category?.name ||
                          (item.kind === 'income'
                            ? 'Доход'
                            : item.kind === 'transfer'
                              ? 'Перевод'
                              : 'Расход')}
                      </Text>
                      <Text style={styles.muted}>
                        {account}
                        {destination ? ` → ${destination}` : ''}
                      </Text>
                      <Text style={styles.muted}>{dateLabel(item.occurred_at)}</Text>
                    </View>
                    <Text
                      style={[
                        styles.amount,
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
                  </View>
                </View>
              );
            })
          )
        ) : entries.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Изменений нет</Text>
            <Text style={styles.muted}>За выбранный период записей в журнале нет.</Text>
          </View>
        ) : (
          entries.map((entry) => (
            <View key={entry.id} style={styles.itemCard}>
              <View style={styles.itemTop}>
                <View style={styles.itemDetails}>
                  <Text style={styles.itemTitle}>{getActivityTitle(entry)}</Text>
                  <Text style={styles.muted}>
                    {entry.entity_type === 'transaction'
                      ? 'Операция'
                      : entry.entity_type === 'account'
                        ? 'Счёт'
                        : 'Бюджет'}{' '}
                    · {actionLabels[entry.action]}
                  </Text>
                  <Text style={styles.muted}>
                    {entry.actor?.display_name || (entry.actor_id ? 'Участник бюджета' : 'Система')}{' '}
                    · {dateLabel(entry.created_at)}
                  </Text>
                </View>
                {getActivityAmount(entry) ? (
                  <Text style={styles.amount}>{getActivityAmount(entry)}</Text>
                ) : null}
              </View>
            </View>
          ))
        )}
        {!loading && pageCount > 1 ? (
          <View style={styles.pagination}>
            <Pressable
              disabled={page === 0}
              onPress={() => setPage((value) => Math.max(0, value - 1))}
            >
              <Text style={[styles.paginationText, page === 0 && styles.disabled]}>← Назад</Text>
            </Pressable>
            <Text style={styles.muted}>
              {page + 1} / {pageCount}
            </Text>
            <Pressable
              disabled={page + 1 >= pageCount}
              onPress={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
            >
              <Text style={[styles.paginationText, page + 1 >= pageCount && styles.disabled]}>
                Вперёд →
              </Text>
            </Pressable>
          </View>
        ) : null}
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
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 7 },
  subtitle: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginTop: 6 },
  content: { paddingBottom: spacing.xl, gap: 10 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  choice: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  choiceActive: { backgroundColor: colors.surfaceMuted, borderColor: colors.accent },
  choiceText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  choiceTextActive: { color: colors.accent },
  filterCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    padding: spacing.md,
    gap: 5,
  },
  filterTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 6 },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 14,
  },
  itemCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: spacing.md,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 9,
  },
  itemDetails: { flex: 1, gap: 4 },
  itemTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  amount: { color: colors.text, fontSize: 13, fontWeight: '800', flexShrink: 0 },
  income: { color: '#287A55' },
  expense: { color: '#B54735' },
  muted: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  emptyCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: spacing.md,
    gap: 5,
  },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  paginationText: { color: colors.accent, fontSize: 13, fontWeight: '800' },
  disabled: { opacity: 0.35 },
  loader: { padding: spacing.lg },
  errorCard: { backgroundColor: '#FCE8E6', borderRadius: 12, padding: 12 },
  errorText: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  dismiss: { color: colors.accent, fontWeight: '800', marginTop: 7 },
});
