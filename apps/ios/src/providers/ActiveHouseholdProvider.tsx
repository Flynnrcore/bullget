import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';

export type HouseholdOption = {
  id: string;
  name: string;
  role: 'owner' | 'member';
};

type HouseholdContextValue = {
  households: HouseholdOption[];
  activeHouseholdId: string | null;
  activeHousehold: HouseholdOption | null;
  loading: boolean;
  error: string | null;
  setActiveHouseholdId: (id: string) => Promise<void>;
  refreshHouseholds: () => void;
};

const HouseholdContext = createContext<HouseholdContextValue | null>(null);

export function ActiveHouseholdProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const [households, setHouseholds] = useState<HouseholdOption[]>([]);
  const [activeHouseholdId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let isMounted = true;

    const loadHouseholds = async () => {
      if (!user) {
        setHouseholds([]);
        setActiveId(null);
        setError(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const { data: memberships, error: membershipError } = await supabase
          .from('household_members')
          .select('household_id, role')
          .eq('user_id', user.id)
          .order('joined_at', { ascending: true });

        if (membershipError) throw membershipError;

        let rows = memberships ?? [];
        if (rows.length === 0) {
          const { error: createError } = await supabase.rpc('create_personal_household', {
            household_name: 'Мой бюджет',
          });
          if (createError) throw createError;

          const { data: refreshed, error: refreshError } = await supabase
            .from('household_members')
            .select('household_id, role')
            .eq('user_id', user.id)
            .order('joined_at', { ascending: true });
          if (refreshError) throw refreshError;
          rows = refreshed ?? [];
        }

        const householdIds = rows.map((row) => row.household_id);
        const { data: householdRows, error: householdError } = householdIds.length
          ? await supabase.from('households').select('id, name, is_archived').in('id', householdIds)
          : { data: [], error: null };

        if (householdError) throw householdError;
        if (!isMounted) return;

        const names = new Map(
          (householdRows ?? [])
            .filter((household) => !household.is_archived)
            .map((household) => [household.id, household.name]),
        );
        const options = rows
          .filter((row) => names.has(row.household_id))
          .map((row) => ({
            id: row.household_id,
            name: names.get(row.household_id) ?? 'Семейный бюджет',
            role: row.role as HouseholdOption['role'],
          }));

        const storageKey = `bullget.active-household.${user.id}`;
        const savedId = await SecureStore.getItemAsync(storageKey);
        if (!isMounted) return;

        setHouseholds(options);
        setActiveId(
          options.some((item) => item.id === savedId) ? savedId : (options[0]?.id ?? null),
        );
      } catch (caughtError) {
        if (!isMounted) return;
        console.warn('Не удалось загрузить семейные бюджеты:', caughtError);
        setError('Не удалось загрузить семейные бюджеты. Проверьте подключение и повторите.');
        setHouseholds([]);
        setActiveId(null);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void loadHouseholds();
    return () => {
      isMounted = false;
    };
  }, [user, revision]);

  const setActiveHouseholdId = useCallback(
    async (id: string) => {
      if (!user || !households.some((household) => household.id === id)) return;
      await SecureStore.setItemAsync(`bullget.active-household.${user.id}`, id);
      setActiveId(id);
    },
    [households, user],
  );

  const refreshHouseholds = useCallback(() => setRevision((value) => value + 1), []);
  const activeHousehold = households.find((item) => item.id === activeHouseholdId) ?? null;

  const value = useMemo(
    () => ({
      households,
      activeHouseholdId,
      activeHousehold,
      loading,
      error,
      setActiveHouseholdId,
      refreshHouseholds,
    }),
    [
      households,
      activeHouseholdId,
      activeHousehold,
      loading,
      error,
      setActiveHouseholdId,
      refreshHouseholds,
    ],
  );

  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}

// Context hooks are intentionally exported alongside their provider.
// eslint-disable-next-line react-refresh/only-export-components
export function useActiveHousehold() {
  const context = useContext(HouseholdContext);
  if (!context)
    throw new Error('useActiveHousehold должен использоваться внутри ActiveHouseholdProvider');
  return context;
}
