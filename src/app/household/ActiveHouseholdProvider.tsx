import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/app/auth';
import { supabase } from '@/shared/api';

export type HouseholdOption = {
  id: string;
  name: string;
  role: 'owner' | 'member';
  is_archived: boolean;
};
type ActiveHouseholdContextValue = {
  households: HouseholdOption[];
  archivedHouseholds: HouseholdOption[];
  activeHouseholdId: string | null;
  setActiveHouseholdId: (id: string) => void;
  loading: boolean;
  refreshHouseholds: () => void;
};
const ActiveHouseholdContext = createContext<ActiveHouseholdContextValue | null>(null);

export const ActiveHouseholdProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [households, setHouseholds] = useState<HouseholdOption[]>([]);
  const [archivedHouseholds, setArchivedHouseholds] = useState<HouseholdOption[]>([]);
  const [activeHouseholdId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!user) {
        setHouseholds([]);
        setArchivedHouseholds([]);
        setActiveId(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      const { data: memberships, error } = await supabase
        .from('household_members')
        .select('household_id, role')
        .eq('user_id', user.id)
        .order('joined_at', { ascending: true });
      if (error) {
        if (alive) {
          setHouseholds([]);
          setArchivedHouseholds([]);
          setActiveId(null);
          setLoading(false);
        }
        return;
      }
      let rows = memberships ?? [];
      if (rows.length === 0) {
        const { error: ensureError } = await supabase.rpc('create_personal_household', {
          household_name: 'Мой бюджет',
        });
        if (!ensureError) {
          const { data: refreshed } = await supabase
            .from('household_members')
            .select('household_id, role')
            .eq('user_id', user.id)
            .order('joined_at', { ascending: true });
          rows = refreshed ?? [];
        }
      }
      const ids = rows.map((row) => row.household_id);
      const { data: householdRows } = ids.length
        ? await supabase.from('households').select('id, name, is_archived').in('id', ids)
        : { data: [] };
      if (!alive) return;
      const names = new Map((householdRows ?? []).map((item) => [item.id, item]));
      const options = rows.map((row) => ({
        id: row.household_id,
        name: names.get(row.household_id)?.name ?? 'Семейный бюджет',
        role: row.role as 'owner' | 'member',
        is_archived: names.get(row.household_id)?.is_archived ?? false,
      }));
      setHouseholds(options.filter((item) => !item.is_archived));
      setArchivedHouseholds(options.filter((item) => item.is_archived));
      const storageKey = `bullget:active-household:${user.id}`;
      const savedId = window.localStorage.getItem(storageKey);
      setActiveId(
        options.some((item) => item.id === savedId && !item.is_archived)
          ? savedId
          : (options.find((item) => !item.is_archived)?.id ?? null),
      );
      setLoading(false);
    };
    void load();
    return () => {
      alive = false;
    };
  }, [user, revision]);

  const setActiveHouseholdId = useCallback(
    (id: string) => {
      if (!households.some((item) => item.id === id) || !user) return;
      window.localStorage.setItem(`bullget:active-household:${user.id}`, id);
      setActiveId(id);
    },
    [households, user],
  );

  const value = useMemo(
    () => ({
      households,
      archivedHouseholds,
      activeHouseholdId,
      setActiveHouseholdId,
      loading,
      refreshHouseholds: () => setRevision((value) => value + 1),
    }),
    [households, archivedHouseholds, activeHouseholdId, setActiveHouseholdId, loading],
  );

  return (
    <ActiveHouseholdContext.Provider value={value}>{children}</ActiveHouseholdContext.Provider>
  );
};

// Context hooks are intentionally exported alongside their provider.
// eslint-disable-next-line react-refresh/only-export-components
export const useActiveHousehold = () => {
  const context = useContext(ActiveHouseholdContext);
  if (!context) throw new Error('useActiveHousehold must be used inside ActiveHouseholdProvider');
  return context;
};
