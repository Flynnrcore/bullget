import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';

type AccountRow = {
  id: string;
  name: string;
  currency: string;
  balance: number;
  is_archived: boolean;
};

type TransactionRow = {
  id: string;
  kind: 'income' | 'expense' | 'transfer';
  amount: number;
  currency: string;
  description: string | null;
  occurred_at: string;
  category: { name: string } | null;
};

export type OverviewOperation = TransactionRow & { accountName: string };

export type OverviewData = {
  balances: Array<{ currency: string; amount: number }>;
  income: Array<{ currency: string; amount: number }>;
  expenses: Array<{ currency: string; amount: number }>;
  previousIncome: Array<{ currency: string; amount: number }>;
  previousExpenses: Array<{ currency: string; amount: number }>;
  chart: Array<{ label: string; income: number; expenses: number; currency: string }>;
  categories: Array<{ name: string; amount: number; currency: string }>;
  operations: OverviewOperation[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
};

const monthStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const toIso = (date: Date) => date.toISOString();

export function useOverviewData(householdId: string | null): OverviewData {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!householdId) {
        setAccounts([]);
        setTransactions([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      const now = new Date();
      const currentStart = monthStart(now);
      const previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const sixMonthsStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);

      const [accountResult, transactionResult] = await Promise.all([
        supabase
          .from('accounts')
          .select('id, name, currency, balance, is_archived')
          .eq('household_id', householdId)
          .order('created_at', { ascending: true }),
        supabase
          .from('transactions')
          .select(
            'id, kind, amount, currency, description, occurred_at, account_id, category:categories(name)',
          )
          .eq('household_id', householdId)
          .gte('occurred_at', toIso(sixMonthsStart))
          .lt('occurred_at', toIso(new Date(now.getFullYear(), now.getMonth() + 1, 1)))
          .order('occurred_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(1000),
      ]);

      if (accountResult.error) throw accountResult.error;
      if (transactionResult.error) throw transactionResult.error;
      if (!active) return;

      const accountRows = (accountResult.data ?? []) as AccountRow[];
      const rawTransactions = (transactionResult.data ?? []) as unknown as Array<
        TransactionRow & { account_id: string }
      >;
      const accountNames = new Map(accountRows.map((account) => [account.id, account.name]));
      setAccounts(accountRows);
      setTransactions(
        rawTransactions.map(({ account_id, ...transaction }) => ({
          ...transaction,
          accountName: accountNames.get(account_id) ?? 'Счёт',
        })) as OverviewOperation[],
      );
      setLoading(false);
    };

    void load().catch((caught: unknown) => {
      if (!active) return;
      setError(caught instanceof Error ? caught.message : 'Не удалось загрузить данные обзора.');
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [householdId, revision]);

  return useMemo(() => {
    const activeAccounts = accounts.filter((account) => !account.is_archived);
    const now = new Date();
    const currentStart = monthStart(now);
    const previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousEnd = currentStart;
    const sumByCurrency = (
      rows: TransactionRow[],
      kind: 'income' | 'expense',
      predicate: (date: Date) => boolean,
    ) => {
      const totals = new Map<string, number>();
      rows.forEach((row) => {
        if (row.kind !== kind || !predicate(new Date(row.occurred_at))) return;
        totals.set(row.currency, (totals.get(row.currency) ?? 0) + Number(row.amount));
      });
      return Array.from(totals, ([currency, amount]) => ({ currency, amount }));
    };
    const inCurrentMonth = (date: Date) => date >= currentStart;
    const inPreviousMonth = (date: Date) => date >= previousStart && date < previousEnd;
    const currencies = new Set(activeAccounts.map((account) => account.currency));
    transactions.forEach((transaction) => currencies.add(transaction.currency));

    const balances = Array.from(currencies, (currency) => ({
      currency,
      amount: activeAccounts
        .filter((account) => account.currency === currency)
        .reduce((sum, account) => sum + Number(account.balance), 0),
    })).filter(
      (item) =>
        item.amount !== 0 || activeAccounts.some((account) => account.currency === item.currency),
    );

    const income = sumByCurrency(transactions, 'income', inCurrentMonth);
    const expenses = sumByCurrency(transactions, 'expense', inCurrentMonth);
    const previousIncome = sumByCurrency(transactions, 'income', inPreviousMonth);
    const previousExpenses = sumByCurrency(transactions, 'expense', inPreviousMonth);

    const chart = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
      const next = new Date(date.getFullYear(), date.getMonth() + 1, 1);
      const currency =
        balances[0]?.currency ??
        transactions.find((row) => row.kind !== 'transfer')?.currency ??
        'RUB';
      const rows = transactions.filter(
        (row) =>
          row.currency === currency &&
          new Date(row.occurred_at) >= date &&
          new Date(row.occurred_at) < next,
      );
      return {
        label: date.toLocaleDateString('ru-RU', { month: 'short' }).replace('.', ''),
        income: rows
          .filter((row) => row.kind === 'income')
          .reduce((sum, row) => sum + Number(row.amount), 0),
        expenses: rows
          .filter((row) => row.kind === 'expense')
          .reduce((sum, row) => sum + Number(row.amount), 0),
        currency,
      };
    });

    const categoryMap = new Map<string, Map<string, number>>();
    transactions.forEach((row) => {
      if (row.kind !== 'expense' || !inCurrentMonth(new Date(row.occurred_at))) return;
      const name = row.category?.name ?? 'Без категории';
      const byCurrency = categoryMap.get(name) ?? new Map<string, number>();
      byCurrency.set(row.currency, (byCurrency.get(row.currency) ?? 0) + Number(row.amount));
      categoryMap.set(name, byCurrency);
    });
    const categories = Array.from(categoryMap, ([name, values]) =>
      Array.from(values, ([currency, amount]) => ({ name, currency, amount })),
    )
      .flat()
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);

    const operations = (transactions as OverviewOperation[]).slice(0, 5);
    return {
      balances,
      income,
      expenses,
      previousIncome,
      previousExpenses,
      chart,
      categories,
      operations,
      loading,
      error,
      refresh,
    };
  }, [accounts, transactions, loading, error, refresh]);
}
