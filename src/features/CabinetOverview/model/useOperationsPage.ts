import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import type { DateRange } from '@/shared/ui/DateRangePicker';
import type { Account, CabinetOperation } from '@/features/CabinetOverview/model/useCabinetData';

const PAGE_SIZE = 20;

type HistoryTransaction = {
  id: string;
  account_id: string;
  kind: 'income' | 'expense' | 'transfer';
  amount: number;
  currency: string;
  description: string | null;
  occurred_at: string;
  transfer_to_account_id: string | null;
  category: { id: string; name: string } | null;
};

type OperationsPageData = {
  operations: CabinetOperation[];
  totalCount: number;
  page: number;
  pageCount: number;
  loading: boolean;
  error: string | null;
  setPage: (page: number) => void;
  exportAll: () => Promise<CabinetOperation[]>;
  refresh: () => void;
};

export const useOperationsPage = (
  period: DateRange,
  householdId: string | null,
  accounts: Account[],
  enabled: boolean,
  searchText: string,
): OperationsPageData => {
  const [rows, setRows] = useState<HistoryTransaction[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const start = period[0]
    ? new Date(period[0].getFullYear(), period[0].getMonth(), period[0].getDate()).toISOString()
    : null;
  const end = period[1]
    ? new Date(period[1].getFullYear(), period[1].getMonth(), period[1].getDate() + 1).toISOString()
    : null;
  const normalizedSearch = searchText.trim();
  const queryKey = [start, end, householdId, normalizedSearch].join('|');
  const [pageState, setPageState] = useState({ key: '', page: 0 });
  const requestedPage = pageState.key === queryKey ? pageState.page : 0;
  const page = Math.min(requestedPage, Math.max(0, Math.ceil(totalCount / PAGE_SIZE) - 1));
  const setPage = (nextPage: number) =>
    setPageState({
      key: queryKey,
      page: Math.max(0, Math.min(Math.ceil(totalCount / PAGE_SIZE) - 1, nextPage)),
    });

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!enabled) return;
      if (!householdId) {
        setRows([]);
        setTotalCount(0);
        setLoading(false);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);
      const from = page * PAGE_SIZE;
      let query = supabase
        .from('transactions')
        .select(
          'id, account_id, kind, amount, currency, description, occurred_at, transfer_to_account_id, category:categories(id, name)',
          { count: 'exact' },
        )
        .eq('household_id', householdId)
        .order('occurred_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (start) query = query.gte('occurred_at', start);
      if (end) query = query.lt('occurred_at', end);
      if (normalizedSearch) query = query.ilike('description', `%${normalizedSearch}%`);

      const { data, count, error: queryError } = await query;
      if (queryError) throw queryError;
      if (!active) return;

      setRows((data ?? []) as unknown as HistoryTransaction[]);
      setTotalCount(count ?? 0);
      setLoading(false);
    };

    load().catch((loadError: unknown) => {
      if (!active) return;
      setError(getErrorMessage(loadError, 'Не удалось загрузить историю операций'));
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [enabled, householdId, start, end, page, revision, normalizedSearch]);

  const operations = useMemo(() => {
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    return rows.map((item) => {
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
  }, [rows, accounts]);

  const exportAll = async (): Promise<CabinetOperation[]> => {
    if (!householdId) return [];
    const allRows: HistoryTransaction[] = [];
    for (let from = 0; ; from += 500) {
      let query = supabase
        .from('transactions')
        .select(
          'id, account_id, kind, amount, currency, description, occurred_at, transfer_to_account_id, category:categories(id, name)',
        )
        .eq('household_id', householdId)
        .order('occurred_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + 499);
      if (start) query = query.gte('occurred_at', start);
      if (end) query = query.lt('occurred_at', end);
      if (normalizedSearch) query = query.ilike('description', `%${normalizedSearch}%`);
      const { data, error: queryError } = await query;
      if (queryError) throw queryError;
      const batch = (data ?? []) as unknown as HistoryTransaction[];
      allRows.push(...batch);
      if (batch.length < 500) break;
    }
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    return allRows.map((item) => {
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
  };

  return {
    operations,
    totalCount,
    page,
    pageCount: Math.ceil(totalCount / PAGE_SIZE),
    loading,
    error,
    setPage,
    exportAll,
    refresh: () => setRevision((value) => value + 1),
  };
};
