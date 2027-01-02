import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import type { DateRange } from '@/shared/ui/DateRangePicker';
import { getPreviousComparisonRange } from './periodComparison.mjs';

export type Account = {
  id: string;
  name: string;
  currency: string;
  balance: number;
  visibility: 'shared' | 'private';
  is_archived: boolean;
};

type Transaction = {
  id: string;
  account_id: string;
  kind: 'income' | 'expense' | 'transfer';
  amount: number;
  currency: string;
  description: string | null;
  occurred_at: string;
  category: { id: string; name: string } | null;
  account: { id: string; name: string } | null;
  transfer_to_account_id: string | null;
};

export type CabinetOperation = {
  id: string;
  accountId: string;
  accountName: string;
  transferToAccountId: string | null;
  transferToAccountName: string;
  categoryId: string | null;
  categoryName: string;
  description: string;
  date: string;
  amount: number;
  currency: string;
  kind: Transaction['kind'];
};

export type CabinetChartPoint = {
  month: string;
  income: number;
  expenses: number;
  currency: string;
};

export type CabinetExpenseCategory = {
  name: string;
  value: number;
  color: string;
  currency: string;
};

type CabinetData = {
  accounts: Account[];
  activeAccounts: Account[];
  operations: CabinetOperation[];
  chart: CabinetChartPoint[];
  expensesByCategory: CabinetExpenseCategory[];
  chartCurrencies: string[];
  income: number;
  expenses: number;
  previousIncome: number;
  previousExpenses: number;
  projectedExpenses: number | null;
  balance: number;
  currencySummaries: Array<{
    currency: string;
    income: number;
    expenses: number;
    previousIncome: number;
    previousExpenses: number;
    projectedExpenses: number | null;
    balance: number;
  }>;
  loading: boolean;
  revision: number;
  error: string | null;
  refresh: () => void;
};

const categoryColors = ['#529275', '#FED174', '#FEAB8D', '#AFBDA0', '#C8C8CA', '#9B8AC4'];

export const useCabinetData = (
  period: DateRange,
  householdId: string | null,
  includeTransactions = true,
): CabinetData => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [previousTransactions, setPreviousTransactions] = useState<
    Array<Pick<Transaction, 'kind' | 'amount' | 'currency'>>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);
  const start = period[0]
    ? new Date(period[0].getFullYear(), period[0].getMonth(), period[0].getDate()).toISOString()
    : null;
  const end = period[1]
    ? new Date(period[1].getFullYear(), period[1].getMonth(), period[1].getDate() + 1).toISOString()
    : null;
  const previousRange = getPreviousComparisonRange(period);
  const previousStart = previousRange?.start;
  const previousEnd = previousRange?.end;

  useEffect(() => {
    let active = true;

    const load = async () => {
      setLoading(true);
      setError(null);

      if (!householdId) {
        if (active) {
          setAccounts([]);
          setTransactions([]);
          setPreviousTransactions([]);
          setLoading(false);
        }
        return;
      }

      const loadTransactions = async () => {
        if (!includeTransactions) return [];
        const rows: Transaction[] = [];
        for (let from = 0; ; from += 500) {
          let query = supabase
            .from('transactions')
            .select(
              'id, account_id, kind, amount, currency, description, occurred_at, transfer_to_account_id, category:categories(id, name)',
            )
            .eq('household_id', householdId)
            .order('occurred_at', { ascending: false })
            .order('id', { ascending: false });
          if (start) query = query.gte('occurred_at', start);
          if (end) query = query.lt('occurred_at', end);

          const { data, error } = await query.range(from, from + 499);
          if (error) throw error;

          const page = (data ?? []) as unknown as Transaction[];
          rows.push(...page);
          if (page.length < 500) return rows;
        }
      };

      const loadPreviousTransactions = async () => {
        if (!includeTransactions || !previousStart || !previousEnd) return [];

        const rows: Array<Pick<Transaction, 'kind' | 'amount' | 'currency'>> = [];
        for (let from = 0; ; from += 500) {
          const { data, error } = await supabase
            .from('transactions')
            .select('kind, amount, currency')
            .eq('household_id', householdId)
            .gte('occurred_at', previousStart)
            .lt('occurred_at', previousEnd)
            .order('occurred_at', { ascending: false })
            .order('id', { ascending: false })
            .range(from, from + 499);
          if (error) throw error;

          const page = (data ?? []) as Array<Pick<Transaction, 'kind' | 'amount' | 'currency'>>;
          rows.push(...page);
          if (page.length < 500) return rows;
        }
      };

      const [accountsOutcome, transactionsOutcome, previousTransactionsOutcome] =
        await Promise.allSettled([
          supabase
            .from('accounts')
            .select('id, name, currency, balance, visibility, is_archived')
            .eq('household_id', householdId)
            .order('created_at', { ascending: true }),
          loadTransactions(),
          loadPreviousTransactions(),
        ]);

      // Accounts are the primary data for this section of the cabinet.
      // A transactions failure must not prevent successfully loaded accounts
      // from being displayed.
      if (accountsOutcome.status === 'rejected') throw accountsOutcome.reason;
      if (accountsOutcome.value.error) throw accountsOutcome.value.error;

      if (active) {
        setAccounts((accountsOutcome.value.data ?? []) as Account[]);
      }

      if (transactionsOutcome.status === 'rejected') {
        throw transactionsOutcome.reason;
      }
      if (previousTransactionsOutcome.status === 'rejected') {
        throw previousTransactionsOutcome.reason;
      }

      if (active) {
        setTransactions(transactionsOutcome.value);
        setPreviousTransactions(previousTransactionsOutcome.value);
        setLoading(false);
      }
    };

    load().catch((loadError: unknown) => {
      if (!active) return;
      setError(getErrorMessage(loadError, 'Не удалось загрузить финансовые данные'));
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [start, end, previousStart, previousEnd, revision, householdId, includeTransactions]);

  return useMemo(() => {
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    const activeAccounts = accounts.filter((account) => !account.is_archived);
    const incomeAndExpenses = { income: 0, expenses: 0, expensesToDate: 0 };
    const previousTotals = { income: 0, expenses: 0 };
    const currencyTotals = new Map<
      string,
      {
        income: number;
        expenses: number;
        expensesToDate: number;
        previousIncome: number;
        previousExpenses: number;
        balance: number;
      }
    >();
    const getCurrencyTotals = (currency: string) => {
      const existing = currencyTotals.get(currency);
      if (existing) return existing;
      const created = {
        income: 0,
        expenses: 0,
        expensesToDate: 0,
        previousIncome: 0,
        previousExpenses: 0,
        balance: 0,
      };
      currencyTotals.set(currency, created);
      return created;
    };
    for (const account of activeAccounts)
      getCurrencyTotals(account.currency).balance += Number(account.balance);
    const monthly = new Map<string, CabinetChartPoint>();
    const categoryTotals = new Map<string, number>();
    const chartCurrencies = new Set<string>();
    for (const transaction of transactions) {
      const amount = Number(transaction.amount);
      if (transaction.kind !== 'transfer') chartCurrencies.add(transaction.currency);

      const currencyTotal = getCurrencyTotals(transaction.currency);
      if (transaction.kind === 'income') {
        currencyTotal.income += amount;
        incomeAndExpenses.income += amount;
      } else if (transaction.kind === 'expense') {
        currencyTotal.expenses += amount;
        incomeAndExpenses.expenses += amount;
        if (new Date(transaction.occurred_at).getTime() <= now) {
          incomeAndExpenses.expensesToDate += amount;
          currencyTotal.expensesToDate += amount;
        }

        const categoryName = transaction.category?.name || 'Без категории';
        categoryTotals.set(categoryName, (categoryTotals.get(categoryName) ?? 0) + amount);
      }
    }

    for (const transaction of previousTransactions) {
      const currencyTotal = getCurrencyTotals(transaction.currency);
      if (transaction.kind === 'income') {
        previousTotals.income += Number(transaction.amount);
        currencyTotal.previousIncome += Number(transaction.amount);
      }
      if (transaction.kind === 'expense') {
        previousTotals.expenses += Number(transaction.amount);
        currencyTotal.previousExpenses += Number(transaction.amount);
      }
    }

    // Transactions arrive newest first; walk backwards to preserve chronological chart aggregation.
    for (let index = transactions.length - 1; index >= 0; index -= 1) {
      const transaction = transactions[index];
      if (transaction.kind === 'transfer') continue;

      const date = new Date(transaction.occurred_at);
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      const point = monthly.get(key) ?? {
        month: new Intl.DateTimeFormat('ru-RU', { month: 'short' }).format(date),
        income: 0,
        expenses: 0,
        currency: transaction.currency,
      };

      if (transaction.kind === 'income') point.income += Number(transaction.amount);
      if (transaction.kind === 'expense') point.expenses += Number(transaction.amount);
      monthly.set(key, point);
    }

    const expensesByCategory = [...categoryTotals.entries()]
      .map(([name, value], index) => ({
        name,
        value,
        color: categoryColors[index % categoryColors.length],
        currency: chartCurrencies.size === 1 ? [...chartCurrencies][0] : 'RUB',
      }))
      .sort((a, b) => b.value - a.value);

    const periodStartMs = start ? new Date(start).getTime() : Number.NaN;
    const periodEndMs = end ? new Date(end).getTime() : Number.NaN;
    const elapsedMs = Math.min(now, periodEndMs) - periodStartMs;
    const totalPeriodMs = periodEndMs - periodStartMs;
    const projectedExpenses =
      Number.isFinite(elapsedMs) &&
      Number.isFinite(totalPeriodMs) &&
      elapsedMs > 0 &&
      now < periodEndMs
        ? (incomeAndExpenses.expensesToDate / elapsedMs) * totalPeriodMs
        : null;
    const currencySummaries = [...currencyTotals.entries()]
      .map(([currency, totals]) => ({
        currency,
        ...totals,
        projectedExpenses:
          Number.isFinite(elapsedMs) &&
          Number.isFinite(totalPeriodMs) &&
          elapsedMs > 0 &&
          now < periodEndMs
            ? (totals.expensesToDate / elapsedMs) * totalPeriodMs
            : null,
      }))
      .sort((a, b) => a.currency.localeCompare(b.currency));

    const operations = transactions.map((item) => {
      const account = accountById.get(item.account_id);
      return {
        id: item.id,
        accountId: item.account_id,
        accountName: account?.name ?? '',
        transferToAccountId: item.transfer_to_account_id,
        transferToAccountName: item.transfer_to_account_id
          ? (accountById.get(item.transfer_to_account_id)?.name ?? '')
          : '',
        categoryId: item.category?.id ?? null,
        categoryName: item.category?.name || 'Без категории',
        description: item.description || account?.name || 'Операция',
        date: item.occurred_at,
        amount: Number(item.amount),
        currency: item.currency,
        kind: item.kind,
      };
    });

    return {
      accounts,
      activeAccounts,
      operations,
      chart: [...monthly.values()].slice(-6),
      expensesByCategory,
      chartCurrencies: [...chartCurrencies].sort(),
      income: incomeAndExpenses.income,
      expenses: incomeAndExpenses.expenses,
      previousIncome: previousTotals.income,
      previousExpenses: previousTotals.expenses,
      projectedExpenses,
      balance: activeAccounts.reduce((sum, account) => sum + Number(account.balance), 0),
      currencySummaries,
      loading,
      revision,
      error,
      refresh,
    };
  }, [
    accounts,
    transactions,
    previousTransactions,
    start,
    end,
    loading,
    error,
    refresh,
    revision,
    now,
  ]);
};
