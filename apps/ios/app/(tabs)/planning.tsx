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
import { getMobileErrorMessage } from '@/lib/getErrorMessage';
import { supabase } from '@/lib/supabase';
import { useActiveHousehold } from '@/providers/ActiveHouseholdProvider';
import { useAuth } from '@/providers/AuthProvider';
import { colors, spacing } from '@/theme';

type PeriodMode = 'monthly' | 'automatic' | 'custom';
type Category = { id: string; name: string; color: string | null; household_id: string | null };
type Budget = {
  id: string;
  category_id: string;
  name: string;
  amount_limit: number;
  currency: string;
  starts_on: string;
  ends_on: string | null;
};
type BudgetCard = Budget & { categoryName: string; spent: number };
type Summary = {
  currency: string;
  planned: number;
  actual: number;
  income: number;
  net: number;
  remaining: number;
  daily: number;
};

const pad = (value: number) => String(value).padStart(2, '0');
const dateString = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const monthString = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
const money = (value: number, currency: string) => {
  try {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${Math.round(value).toLocaleString('ru-RU')} ${currency}`;
  }
};
const dateAtDay = (year: number, month: number, day: number) =>
  new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
const automaticRange = (date: Date, firstDay: number, secondDay: number, offset: number) => {
  const anchors: Date[] = [];
  for (let month = -14; month <= 14; month += 1) {
    const base = new Date(date.getFullYear(), date.getMonth() + month, 1);
    anchors.push(dateAtDay(base.getFullYear(), base.getMonth(), firstDay));
    anchors.push(dateAtDay(base.getFullYear(), base.getMonth(), secondDay));
  }
  const unique = anchors
    .filter(
      (item, index) =>
        anchors.findIndex((candidate) => dateString(candidate) === dateString(item)) === index,
    )
    .sort((a, b) => a.getTime() - b.getTime());
  const current = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const index = unique.findIndex(
    (item, i) => i < unique.length - 1 && item <= current && unique[i + 1] > current,
  );
  const safeIndex = Math.max(0, Math.min(unique.length - 2, index + offset));
  const end = new Date(unique[safeIndex + 1]);
  end.setDate(end.getDate() - 1);
  return { start: dateString(unique[safeIndex]), end: dateString(end) };
};
const localStartIso = (value: string) => new Date(`${value}T00:00:00`).toISOString();
const nextDate = (value: string) => {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + 1);
  return dateString(date);
};

export default function PlanningScreen() {
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [mode, setMode] = useState<PeriodMode>('automatic');
  const [month, setMonth] = useState(monthString(new Date()));
  const [firstPayday, setFirstPayday] = useState('5');
  const [secondPayday, setSecondPayday] = useState('20');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [customStart, setCustomStart] = useState(
    dateString(new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
  );
  const [customEnd, setCustomEnd] = useState(
    dateString(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0)),
  );
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<BudgetCard[]>([]);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [currencies, setCurrencies] = useState<string[]>(['RUB']);
  const [currency, setCurrency] = useState('RUB');
  const [categoryId, setCategoryId] = useState('');
  const [limit, setLimit] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const automatic = useMemo(
    () =>
      automaticRange(
        new Date(),
        Number(firstPayday) || 5,
        Number(secondPayday) || 20,
        periodOffset,
      ),
    [firstPayday, secondPayday, periodOffset],
  );
  const range = useMemo(() => {
    if (mode === 'automatic') return automatic;
    if (mode === 'custom') return { start: customStart, end: customEnd };
    const [year, monthNumber] = month.split('-').map(Number);
    const start = new Date(year, monthNumber - 1, 1);
    const end = new Date(year, monthNumber, 0);
    return { start: dateString(start), end: dateString(end) };
  }, [mode, automatic, customStart, customEnd, month]);
  const validRange =
    /^\d{4}-\d{2}-\d{2}$/.test(range.start) &&
    /^\d{4}-\d{2}-\d{2}$/.test(range.end) &&
    range.start <= range.end;
  const expenseCategories = categories.filter(
    (item) => item.household_id === null || item.household_id === activeHouseholdId,
  );
  const load = useCallback(async () => {
    if (!activeHouseholdId || !user) {
      setCategories([]);
      setBudgets([]);
      setSummaries([]);
      setLoading(false);
      return;
    }
    setError(null);
    if (!validRange) {
      setError('Проверьте даты периода: окончание не может быть раньше начала.');
      setLoading(false);
      return;
    }
    const startIso = localStartIso(range.start);
    const endIso = localStartIso(nextDate(range.end));
    const [
      categoryResult,
      budgetResult,
      transactionResult,
      accountResult,
      memberResult,
      settingsResult,
    ] = await Promise.all([
      supabase
        .from('categories')
        .select('id, name, color, household_id')
        .in('kind', ['expense', 'income'])
        .or(`household_id.is.null,household_id.eq.${activeHouseholdId}`)
        .order('name'),
      supabase
        .from('budgets')
        .select('id, category_id, name, amount_limit, currency, starts_on, ends_on')
        .eq('household_id', activeHouseholdId)
        .eq('period', mode === 'monthly' ? 'monthly' : 'custom')
        .eq('starts_on', range.start)
        .eq('ends_on', range.end),
      supabase
        .from('transactions')
        .select('kind, category_id, amount, currency')
        .eq('household_id', activeHouseholdId)
        .eq('kind', 'expense')
        .gte('occurred_at', startIso)
        .lt('occurred_at', endIso),
      supabase
        .from('accounts')
        .select('currency')
        .eq('household_id', activeHouseholdId)
        .eq('is_archived', false),
      supabase
        .from('household_members')
        .select('role, can_manage_budgets')
        .eq('household_id', activeHouseholdId)
        .eq('user_id', user.id)
        .single(),
      supabase
        .from('household_budget_period_settings')
        .select('first_payday, second_payday')
        .eq('household_id', activeHouseholdId)
        .maybeSingle(),
    ]);
    const failure =
      categoryResult.error ||
      budgetResult.error ||
      transactionResult.error ||
      accountResult.error ||
      memberResult.error ||
      settingsResult.error;
    if (failure) throw failure;
    setCategories((categoryResult.data ?? []) as Category[]);
    const accountCurrencies = [
      ...new Set((accountResult.data ?? []).map((item) => item.currency)),
    ].sort();
    const availableCurrencies = accountCurrencies.length ? accountCurrencies : ['RUB'];
    setCurrencies(availableCurrencies);
    setCurrency((current) =>
      availableCurrencies.includes(current) ? current : availableCurrencies[0],
    );
    setCanManage(
      memberResult.data.role === 'owner' || memberResult.data.can_manage_budgets === true,
    );
    setFirstPayday(String(settingsResult.data?.first_payday ?? 5));
    setSecondPayday(String(settingsResult.data?.second_payday ?? 20));

    const categoryRows = (categoryResult.data ?? []) as Category[];
    const spent = new Map<string, number>();
    const totals = new Map<string, number>();
    const incomeTotals = new Map<string, number>();
    for (const transaction of transactionResult.data ?? []) {
      const amount = Number(transaction.amount);
      const target = transaction.kind === 'income' ? incomeTotals : totals;
      target.set(transaction.currency, (target.get(transaction.currency) ?? 0) + amount);
      if (transaction.kind === 'expense' && transaction.category_id) {
        const key = `${transaction.category_id}:${transaction.currency}`;
        spent.set(key, (spent.get(key) ?? 0) + amount);
      }
    }
    const rows = (budgetResult.data ?? []) as Budget[];
    setBudgets(
      rows.map((budget) => ({
        ...budget,
        categoryName:
          categoryRows.find((item) => item.id === budget.category_id)?.name ?? budget.name,
        spent: spent.get(`${budget.category_id}:${budget.currency}`) ?? 0,
      })),
    );
    const dayAfterEnd = new Date(`${range.end}T00:00:00`);
    dayAfterEnd.setDate(dayAfterEnd.getDate() + 1);
    const today = new Date();
    const startDate = new Date(`${range.start}T00:00:00`);
    const daysRemaining =
      today < startDate
        ? Math.max(1, Math.ceil((dayAfterEnd.getTime() - startDate.getTime()) / 86400000))
        : today >= dayAfterEnd
          ? 0
          : Math.max(1, Math.ceil((dayAfterEnd.getTime() - today.getTime()) / 86400000));
    const allCurrencies = new Set([
      ...rows.map((item) => item.currency),
      ...totals.keys(),
      ...incomeTotals.keys(),
    ]);
    setSummaries(
      [...allCurrencies].sort().map((itemCurrency) => {
        const planned = rows
          .filter((item) => item.currency === itemCurrency)
          .reduce((sum, item) => sum + Number(item.amount_limit), 0);
        const actual = totals.get(itemCurrency) ?? 0;
        const income = incomeTotals.get(itemCurrency) ?? 0;
        const net = income - actual;
        const remaining = planned - actual;
        return {
          currency: itemCurrency,
          planned,
          actual,
          income,
          net,
          remaining,
          daily: daysRemaining ? Math.max(0, remaining) / daysRemaining : 0,
        };
      }),
    );
  }, [activeHouseholdId, user, range.start, range.end, validRange, mode]);

  useEffect(() => {
    let active = true;
    // The loader synchronizes React state with the asynchronous Supabase request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
      .catch((caught: unknown) => {
        if (active) setError(getMobileErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load, revision]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setRefreshing(false);
    }
  };

  const savePeriodSettings = async () => {
    const first = Number(firstPayday);
    const second = Number(secondPayday);
    if (
      !activeHouseholdId ||
      !Number.isInteger(first) ||
      !Number.isInteger(second) ||
      first < 1 ||
      first > 31 ||
      second < 1 ||
      second > 31 ||
      first === second
    ) {
      setError('Укажите два разных дня выплат от 1 до 31.');
      return;
    }
    setSavingSettings(true);
    setError(null);
    const { error: saveError } = await supabase.from('household_budget_period_settings').upsert(
      {
        household_id: activeHouseholdId,
        first_payday: first,
        second_payday: second,
        updated_by: user?.id,
      },
      { onConflict: 'household_id' },
    );
    setSavingSettings(false);
    if (saveError) setError(getMobileErrorMessage(saveError));
    else {
      setPeriodOffset(0);
      setRevision((value) => value + 1);
    }
  };

  const resetEditor = () => {
    setEditingId(null);
    setCategoryId('');
    setLimit('');
  };
  const saveBudget = async () => {
    const amount = Number(limit.replace(',', '.'));
    if (!activeHouseholdId || !user || !Number.isFinite(amount) || amount <= 0) {
      setError('Укажите лимит больше нуля.');
      return;
    }
    if (!validRange) {
      setError('Проверьте даты бюджетного периода.');
      return;
    }
    if (!editingId && !expenseCategories.some((item) => item.id === categoryId)) {
      setError('Выберите категорию расходов.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingId) {
        const { error: updateError } = await supabase
          .from('budgets')
          .update({ amount_limit: amount })
          .eq('id', editingId);
        if (updateError) throw updateError;
      } else {
        if (budgets.some((item) => item.category_id === categoryId && item.currency === currency)) {
          throw new Error('Для этой категории и валюты лимит на выбранный период уже существует.');
        }
        const category = expenseCategories.find((item) => item.id === categoryId);
        const { error: insertError } = await supabase.from('budgets').insert({
          household_id: activeHouseholdId,
          category_id: categoryId,
          created_by: user.id,
          name: category?.name ?? 'Бюджет',
          amount_limit: amount,
          currency,
          period: mode === 'monthly' ? 'monthly' : 'custom',
          visibility: 'shared',
          starts_on: range.start,
          ends_on: range.end,
        });
        if (insertError) throw insertError;
      }
      resetEditor();
      setRevision((value) => value + 1);
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const deleteBudget = (budget: BudgetCard) => {
    Alert.alert(
      'Удалить лимит?',
      `Лимит «${budget.categoryName}» за выбранный период будет удалён.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            const { error: deleteError } = await supabase
              .from('budgets')
              .delete()
              .eq('id', budget.id);
            if (deleteError) setError(getMobileErrorMessage(deleteError));
            else {
              if (editingId === budget.id) resetEditor();
              setRevision((value) => value + 1);
            }
          },
        },
      ],
    );
  };

  const createCategory = async () => {
    const name = newCategoryName.trim();
    if (!activeHouseholdId || !user || !name) {
      setError('Введите название категории.');
      return;
    }
    if (
      categories.some(
        (item) => item.name.toLocaleLowerCase('ru-RU') === name.toLocaleLowerCase('ru-RU'),
      )
    ) {
      setError('Категория с таким названием уже существует.');
      return;
    }
    setSaving(true);
    const { error: insertError } = await supabase.from('categories').insert({
      household_id: activeHouseholdId,
      created_by: user.id,
      name,
      kind: 'expense',
      color: '#529275',
    });
    setSaving(false);
    if (insertError) setError(getMobileErrorMessage(insertError));
    else {
      setNewCategoryName('');
      setShowCategoryForm(false);
      setRevision((value) => value + 1);
    }
  };

  const currentCurrencyBudgets = budgets.filter((item) => item.currency === currency);
  const currentSummary = summaries.find((item) => item.currency === currency);
  const remainingLabel = currentSummary
    ? money(currentSummary.remaining, currency)
    : money(0, currency);
  const periodLabel = `${range.start} — ${range.end}`;

  return (
    <Page scroll={false}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>КОНТРОЛЬ БЮДЖЕТА</Text>
        <Text style={styles.title}>Планирование</Text>
        <Text style={styles.subtitle}>Плановые лимиты и фактические расходы по категориям</Text>
      </View>
      {error ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => setError(null)}>
            <Text style={styles.link}>Закрыть</Text>
          </Pressable>
        </View>
      ) : null}
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.panel}>
          <Text style={styles.sectionTitle}>Бюджетный период</Text>
          <View style={styles.chips}>
            <Choice
              label="По выплатам"
              active={mode === 'automatic'}
              onPress={() => {
                setMode('automatic');
                resetEditor();
              }}
            />
            <Choice
              label="Месяц"
              active={mode === 'monthly'}
              onPress={() => {
                setMode('monthly');
                resetEditor();
              }}
            />
            <Choice
              label="Вручную"
              active={mode === 'custom'}
              onPress={() => {
                setMode('custom');
                resetEditor();
              }}
            />
          </View>
          {mode === 'monthly' ? (
            <View style={styles.navRow}>
              <Pressable
                onPress={() => {
                  const [y, m] = month.split('-').map(Number);
                  setMonth(monthString(new Date(y, m - 2, 1)));
                }}
              >
                <Text style={styles.link}>← Предыдущий</Text>
              </Pressable>
              <Text style={styles.periodText}>
                {new Date(`${month}-02T12:00:00`).toLocaleDateString('ru-RU', {
                  month: 'long',
                  year: 'numeric',
                })}
              </Text>
              <Pressable
                onPress={() => {
                  const [y, m] = month.split('-').map(Number);
                  setMonth(monthString(new Date(y, m, 1)));
                }}
              >
                <Text style={styles.link}>Следующий →</Text>
              </Pressable>
            </View>
          ) : mode === 'automatic' ? (
            <>
              <View style={styles.navRow}>
                <Pressable onPress={() => setPeriodOffset((value) => value - 1)}>
                  <Text style={styles.link}>← Ранее</Text>
                </Pressable>
                <Text style={styles.periodText}>{periodLabel}</Text>
                <Pressable onPress={() => setPeriodOffset((value) => value + 1)}>
                  <Text style={styles.link}>Позже →</Text>
                </Pressable>
              </View>
              <Text style={styles.hint}>Периоды рассчитываются по двум датам выплат.</Text>
              <View style={styles.paydayRow}>
                <View style={styles.paydayField}>
                  <Text style={styles.label}>Первая выплата</Text>
                  <TextInput
                    value={firstPayday}
                    onChangeText={setFirstPayday}
                    keyboardType="number-pad"
                    style={styles.input}
                    maxLength={2}
                  />
                </View>
                <View style={styles.paydayField}>
                  <Text style={styles.label}>Вторая выплата</Text>
                  <TextInput
                    value={secondPayday}
                    onChangeText={setSecondPayday}
                    keyboardType="number-pad"
                    style={styles.input}
                    maxLength={2}
                  />
                </View>
                <Pressable
                  style={styles.smallButton}
                  onPress={() => void savePeriodSettings()}
                  disabled={savingSettings}
                >
                  {savingSettings ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.smallButtonText}>Сохранить</Text>
                  )}
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <Text style={styles.label}>Начало периода (ГГГГ-ММ-ДД)</Text>
              <TextInput
                value={customStart}
                onChangeText={setCustomStart}
                style={styles.input}
                placeholder="2027-01-01"
              />
              <Text style={styles.label}>Конец периода (ГГГГ-ММ-ДД)</Text>
              <TextInput
                value={customEnd}
                onChangeText={setCustomEnd}
                style={styles.input}
                placeholder="2027-01-31"
              />
            </>
          )}
        </View>

        <View style={styles.summaryCard}>
          <Text style={styles.sectionTitle}>Сводка за период</Text>
          <View style={styles.chips}>
            {currencies.map((item) => (
              <Choice
                key={item}
                label={item}
                active={currency === item}
                onPress={() => {
                  setCurrency(item);
                  resetEditor();
                }}
              />
            ))}
          </View>
          <View style={styles.summaryGrid}>
            <SummaryItem
              label="Запланировано"
              value={money(currentSummary?.planned ?? 0, currency)}
            />
            <SummaryItem
              label="Доход за период"
              value={money(currentSummary?.income ?? 0, currency)}
            />
            <SummaryItem
              label="Расходы за период"
              value={money(currentSummary?.actual ?? 0, currency)}
            />
            <SummaryItem
              label="Останется после расходов"
              value={money(currentSummary?.net ?? 0, currency)}
              emphasis={!!currentSummary && currentSummary.net < 0}
            />
            <SummaryItem
              label="Остаток"
              value={remainingLabel}
              emphasis={!!currentSummary && currentSummary.remaining < 0}
            />
            <SummaryItem
              label="Можно тратить в день"
              value={money(currentSummary?.daily ?? 0, currency)}
            />
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <View>
            <Text style={styles.sectionTitle}>Лимиты по категориям</Text>
            <Text style={styles.hint}>{periodLabel}</Text>
          </View>
          <Pressable
            onPress={() => {
              resetEditor();
              setShowCategoryForm(false);
            }}
            disabled={!canManage}
          >
            <Text style={[styles.link, !canManage && styles.disabled]}>＋ Лимит</Text>
          </Pressable>
        </View>

        {loading ? <ActivityIndicator color={colors.accent} style={styles.loader} /> : null}
        {!loading && currentCurrencyBudgets.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.sectionTitle}>Лимитов пока нет</Text>
            <Text style={styles.hint}>
              Добавьте лимит для категории, чтобы отслеживать расходы в течение периода.
            </Text>
          </View>
        ) : null}
        {currentCurrencyBudgets.map((budget) => {
          const percent =
            budget.amount_limit > 0 ? Math.min(100, (budget.spent / budget.amount_limit) * 100) : 0;
          const exceeded = budget.spent > budget.amount_limit;
          return (
            <View key={budget.id} style={styles.budgetCard}>
              <View style={styles.budgetTop}>
                <View style={styles.budgetNameWrap}>
                  <Text style={styles.budgetName}>{budget.categoryName}</Text>
                  <Text style={styles.hint}>
                    {money(budget.spent, currency)} из {money(budget.amount_limit, currency)}
                  </Text>
                </View>
                <Text style={[styles.budgetPercent, exceeded && styles.danger]}>
                  {Math.round((budget.spent / budget.amount_limit) * 100)}%
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    exceeded && styles.progressExceeded,
                    { width: `${percent}%` },
                  ]}
                />
              </View>
              <View style={styles.budgetBottom}>
                <Text style={[styles.hint, exceeded && styles.danger]}>
                  {exceeded
                    ? `Превышение: ${money(budget.spent - budget.amount_limit, currency)}`
                    : `Осталось: ${money(budget.amount_limit - budget.spent, currency)}`}
                </Text>
                <View style={styles.actions}>
                  <Pressable
                    onPress={() => {
                      setEditingId(budget.id);
                      setCategoryId(budget.category_id);
                      setCurrency(budget.currency);
                      setLimit(String(budget.amount_limit));
                    }}
                  >
                    <Text style={styles.link}>Изменить</Text>
                  </Pressable>
                  <Pressable onPress={() => deleteBudget(budget)}>
                    <Text style={styles.danger}>Удалить</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          );
        })}

        {canManage ? (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>{editingId ? 'Изменить лимит' : 'Новый лимит'}</Text>
            <Text style={styles.label}>Категория расходов</Text>
            <View style={styles.chips}>
              {expenseCategories.map((item) => {
                const exists =
                  !editingId &&
                  budgets.some(
                    (budget) => budget.category_id === item.id && budget.currency === currency,
                  );
                return (
                  <Choice
                    key={item.id}
                    label={item.name}
                    active={categoryId === item.id}
                    disabled={exists}
                    onPress={() => setCategoryId(item.id)}
                  />
                );
              })}
            </View>
            <Text style={styles.label}>Валюта</Text>
            <View style={styles.chips}>
              {currencies.map((item) => (
                <Choice
                  key={item}
                  label={item}
                  active={currency === item}
                  onPress={() => setCurrency(item)}
                />
              ))}
            </View>
            <Text style={styles.label}>Лимит</Text>
            <TextInput
              value={limit}
              onChangeText={setLimit}
              keyboardType="decimal-pad"
              placeholder="Например, 15000"
              style={styles.input}
            />
            <View style={styles.formActions}>
              {editingId ? (
                <Pressable onPress={resetEditor} style={styles.secondaryButton}>
                  <Text style={styles.secondaryText}>Отмена</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void saveBudget()}
                disabled={saving}
                style={styles.smallButton}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.smallButtonText}>
                    {editingId ? 'Сохранить' : 'Добавить лимит'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        ) : (
          <Text style={styles.hint}>
            У вас нет права управлять бюджетами в этом семейном бюджете.
          </Text>
        )}

        <View style={styles.panel}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Категории расходов</Text>
            <Pressable
              onPress={() => setShowCategoryForm((value) => !value)}
              disabled={!activeHouseholdId}
            >
              <Text style={styles.link}>＋ Добавить</Text>
            </Pressable>
          </View>
          {showCategoryForm ? (
            <View>
              <TextInput
                value={newCategoryName}
                onChangeText={setNewCategoryName}
                placeholder="Название категории"
                style={styles.input}
                maxLength={60}
              />
              <Pressable
                style={styles.smallButton}
                onPress={() => void createCategory()}
                disabled={saving}
              >
                <Text style={styles.smallButtonText}>Создать категорию</Text>
              </Pressable>
            </View>
          ) : null}
          {expenseCategories.map((item) => (
            <View key={item.id} style={styles.categoryRow}>
              <View
                style={[styles.categoryDot, { backgroundColor: item.color || colors.accent }]}
              />
              <Text style={styles.categoryName}>{item.name}</Text>
              <Text style={styles.categoryScope}>{item.household_id ? 'Моя' : 'Общая'}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </Page>
  );
}

function Choice({
  label,
  active,
  onPress,
  disabled = false,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.choice, active && styles.choiceActive, disabled && styles.disabled]}
    >
      <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text>
    </Pressable>
  );
}
function SummaryItem({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <View style={styles.summaryItem}>
      <Text style={styles.hint}>{label}</Text>
      <Text style={[styles.summaryValue, emphasis && styles.danger]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingBottom: spacing.md },
  eyebrow: { color: colors.accentSoft, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 7 },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 6, lineHeight: 19 },
  content: { paddingBottom: spacing.xl, gap: 12 },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 9,
  },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 4,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  choice: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  choiceActive: { borderColor: colors.accent, backgroundColor: '#E8F1EB' },
  choiceText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  choiceTextActive: { color: colors.accent },
  navRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  link: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  periodText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  hint: { color: colors.textSecondary, fontSize: 11, lineHeight: 16 },
  paydayRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  paydayField: { flex: 1 },
  label: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', marginBottom: 5 },
  input: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    color: colors.text,
    fontSize: 13,
    marginBottom: 7,
  },
  smallButton: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  summaryCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 17,
    padding: spacing.md,
    gap: 12,
  },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  summaryItem: { flexGrow: 1, flexBasis: '44%', minWidth: 130, gap: 4 },
  summaryValue: { color: colors.text, fontSize: 15, fontWeight: '800' },
  budgetCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    padding: spacing.md,
    gap: 10,
  },
  budgetTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  budgetNameWrap: { flex: 1, gap: 4 },
  budgetName: { color: colors.text, fontSize: 14, fontWeight: '800' },
  budgetPercent: { color: colors.accent, fontSize: 14, fontWeight: '800' },
  progressTrack: {
    height: 8,
    backgroundColor: colors.surfaceMuted,
    borderRadius: 20,
    overflow: 'hidden',
  },
  progressFill: { height: 8, backgroundColor: colors.accent, borderRadius: 20 },
  progressExceeded: { backgroundColor: colors.danger },
  budgetBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  actions: { flexDirection: 'row', gap: 14 },
  danger: { color: colors.danger, fontSize: 12, fontWeight: '800' },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: 5,
  },
  formActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 9 },
  secondaryButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: colors.textSecondary,
    fontWeight: '700',
    fontSize: 12,
    textAlign: 'center',
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    gap: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  categoryDot: { width: 9, height: 9, borderRadius: 5 },
  categoryName: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '600' },
  categoryScope: { color: colors.textSecondary, fontSize: 10 },
  errorCard: { backgroundColor: '#FCE8E6', borderRadius: 12, padding: 12, marginBottom: 10 },
  errorText: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  disabled: { opacity: 0.35 },
  loader: { padding: 18 },
});
