import { useEffect, useState } from 'react';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import type { DateRange } from '@/shared/ui/DateRangePicker';

const PAGE_SIZE = 20;

export type ActivityLogEntry = {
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

type ActivityLogPage = {
  entries: ActivityLogEntry[];
  totalCount: number;
  page: number;
  pageCount: number;
  loading: boolean;
  error: string | null;
  setPage: (page: number) => void;
  refresh: () => void;
};

export const useActivityLogPage = (
  period: DateRange,
  householdId: string | null,
  enabled: boolean,
): ActivityLogPage => {
  const [entries, setEntries] = useState<ActivityLogEntry[]>([]);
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
  const queryKey = [start, end, householdId].join('|');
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
        setEntries([]);
        setTotalCount(0);
        setLoading(false);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);
      let query = supabase
        .from('finance_activity_log')
        .select(
          'id, entity_type, entity_id, action, actor_id, record_owner_id, visibility, before_data, after_data, created_at, actor:profiles!finance_activity_log_actor_id_fkey(display_name)',
          { count: 'exact' },
        )
        .eq('household_id', householdId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

      if (start) query = query.gte('created_at', start);
      if (end) query = query.lt('created_at', end);

      const { data, count, error: queryError } = await query;
      if (queryError) throw queryError;
      if (!active) return;

      setEntries((data ?? []) as unknown as ActivityLogEntry[]);
      setTotalCount(count ?? 0);
      setLoading(false);
    };

    load().catch((loadError: unknown) => {
      if (!active) return;
      setError(getErrorMessage(loadError, 'Не удалось загрузить журнал активности'));
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [enabled, householdId, start, end, page, revision]);

  return {
    entries,
    totalCount,
    page,
    pageCount: Math.ceil(totalCount / PAGE_SIZE),
    loading,
    error,
    setPage,
    refresh: () => setRevision((value) => value + 1),
  };
};
