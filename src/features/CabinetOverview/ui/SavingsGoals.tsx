import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '@/app/auth';
import { useActiveHousehold } from '@/app/household';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { useConfirmDialog } from '@/shared/ui/ConfirmDialog';
import './SavingsGoals.css';

type Goal = {
  id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  currency: string;
  target_date: string | null;
  created_by: string;
  account_id: string | null;
};

type SavingsAccount = {
  id: string;
  name: string;
  balance: number;
  currency: string;
};

type SavingsGoalsProps = { refreshKey: number; currencies: string[] };

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumFractionDigits: 0 }).format(
    amount,
  );

export const SavingsGoals = ({ refreshKey, currencies }: SavingsGoalsProps) => {
  const { confirm, confirmDialog } = useConfirmDialog();
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [isHouseholdOwner, setIsHouseholdOwner] = useState(false);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [accounts, setAccounts] = useState<SavingsAccount[]>([]);
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('0');
  const [currency, setCurrency] = useState(currencies[0] ?? 'RUB');
  const [accountId, setAccountId] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      if (!activeHouseholdId) {
        setHouseholdId(null);
        setIsHouseholdOwner(false);
        setGoals([]);
        setAccounts([]);
        return;
      }
      const { data: membership, error: membershipError } = await supabase
        .from('household_members')
        .select('role')
        .eq('household_id', activeHouseholdId)
        .eq('user_id', user.id)
        .single();
      if (membershipError) throw membershipError;
      setHouseholdId(activeHouseholdId);
      setIsHouseholdOwner(membership.role === 'owner');

      const [goalsResult, accountsResult] = await Promise.all([
        supabase
          .from('savings_goals')
          .select(
            'id, name, target_amount, current_amount, currency, target_date, created_by, account_id',
          )
          .eq('household_id', activeHouseholdId)
          .order('created_at', { ascending: false }),
        supabase
          .from('accounts')
          .select('id, name, balance, currency')
          .eq('household_id', activeHouseholdId)
          .eq('visibility', 'shared')
          .eq('is_archived', false)
          .order('created_at', { ascending: true }),
      ]);
      if (goalsResult.error) throw goalsResult.error;
      if (accountsResult.error) throw accountsResult.error;
      setGoals((goalsResult.data ?? []) as Goal[]);
      setAccounts((accountsResult.data ?? []) as SavingsAccount[]);
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Не удалось загрузить цели.'));
    } finally {
      setLoading(false);
    }
  }, [user, activeHouseholdId]);

  useEffect(() => {
    // Async request owns loading and result state; updates follow the network response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey, revision]);
  useEffect(() => {
    if (currencies.length && !currencies.includes(currency) && !accountId) {
      // Keep the selected currency valid when available currencies change.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCurrency(currencies[0]);
    }
  }, [currencies, currency, accountId]);

  const reset = () => {
    setEditingId(null);
    setName('');
    setTargetAmount('');
    setCurrentAmount('0');
    setAccountId('');
    setTargetDate('');
    setError(null);
  };

  const handleAccountChange = (nextAccountId: string) => {
    setAccountId(nextAccountId);
    const account = accounts.find((item) => item.id === nextAccountId);
    if (account) {
      setCurrency(account.currency);
      setCurrentAmount(String(Math.max(0, Number(account.balance))));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = Number(targetAmount);
    const current = Number(currentAmount);
    if (
      !user ||
      !householdId ||
      !name.trim() ||
      !Number.isFinite(target) ||
      target <= 0 ||
      !Number.isFinite(current) ||
      current < 0 ||
      (!accountId && current > target)
    ) {
      setError('Проверьте название и суммы: накоплено не может быть больше целевой суммы.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const values = {
        name: name.trim(),
        target_amount: target,
        current_amount: current,
        currency,
        target_date: targetDate || null,
        account_id: accountId || null,
      };
      const result = editingId
        ? await supabase.from('savings_goals').update(values).eq('id', editingId)
        : await supabase.from('savings_goals').insert({
            ...values,
            household_id: householdId,
            created_by: user.id,
            visibility: 'shared',
          });
      if (result.error) throw result.error;
      reset();
      setRevision((value) => value + 1);
    } catch (saveError) {
      setError(getErrorMessage(saveError, 'Не удалось сохранить цель.'));
    } finally {
      setSaving(false);
    }
  };

  const edit = (goal: Goal) => {
    setEditingId(goal.id);
    setName(goal.name);
    setTargetAmount(String(goal.target_amount));
    setCurrentAmount(String(goal.current_amount));
    setCurrency(goal.currency);
    setAccountId(goal.account_id ?? '');
    setTargetDate(goal.target_date ?? '');
    setError(null);
  };

  const remove = async (goal: Goal) => {
    if (
      !(await confirm({
        title: 'Удалить цель накоплений?',
        message: `Цель «${goal.name}» будет удалена. Это действие нельзя отменить.`,
        confirmLabel: 'Удалить',
      }))
    )
      return;
    const { error: deleteError } = await supabase.from('savings_goals').delete().eq('id', goal.id);
    if (deleteError) {
      setError(getErrorMessage(deleteError));
      return;
    }
    if (editingId === goal.id) reset();
    setRevision((value) => value + 1);
  };

  const totals = useMemo(() => {
    const result = new Map<string, { current: number; target: number }>();
    goals.forEach((goal) => {
      const value = result.get(goal.currency) ?? { current: 0, target: 0 };
      value.current += Number(goal.current_amount);
      value.target += Number(goal.target_amount);
      result.set(goal.currency, value);
    });
    return [...result.entries()];
  }, [goals]);

  return (
    <section className="savings-goals">
      <header className="savings-goals__header">
        <div>
          <h4>Цели накоплений</h4>
          <p>Следите за прогрессом и приближайтесь к важным покупкам.</p>
        </div>
      </header>

      {totals.length > 0 && (
        <div className="savings-goals__totals">
          {totals.map(([code, value]) => (
            <div className="savings-goals__total" key={code}>
              <span>{code} · накоплено</span>
              <strong>{money(value.current, code)}</strong>
              <small>из {money(value.target, code)}</small>
            </div>
          ))}
        </div>
      )}

      <form className="savings-goals__form" onSubmit={handleSubmit}>
        <h5>{editingId ? 'Изменить цель' : 'Новая цель'}</h5>
        <label>
          Название
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            placeholder="Например, отпуск"
            required
          />
        </label>
        <label>
          Целевая сумма
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={targetAmount}
            onChange={(event) => setTargetAmount(event.target.value)}
            placeholder="100000"
            required
          />
        </label>
        <label>
          Счёт для накопления
          <select value={accountId} onChange={(event) => handleAccountChange(event.target.value)}>
            <option value="">Без привязки — вести вручную</option>
            {accounts
              .filter(
                (account) =>
                  (account.currency === currency || account.id === accountId) &&
                  !goals.some((goal) => goal.account_id === account.id && goal.id !== editingId),
              )
              .map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {money(Number(account.balance), account.currency)}
                </option>
              ))}
          </select>
        </label>
        <label>
          {accountId ? 'Уже накоплено · автоматически' : 'Уже накоплено'}
          <input
            type="number"
            min="0"
            step="0.01"
            value={currentAmount}
            onChange={(event) => setCurrentAmount(event.target.value)}
            disabled={Boolean(accountId)}
            required
          />
        </label>
        <label>
          Валюта
          <select
            value={currency}
            disabled={Boolean(accountId)}
            onChange={(event) => {
              setCurrency(event.target.value);
              setAccountId('');
            }}
          >
            {(currencies.length ? currencies : ['RUB']).map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          Желаемая дата
          <input
            type="date"
            value={targetDate}
            onChange={(event) => setTargetDate(event.target.value)}
          />
        </label>
        {accountId && (
          <p className="savings-goals__account-hint">
            Прогресс равен балансу этого счёта. Все доходы, расходы и переводы на него или с него
            учитываются автоматически. Используйте отдельный счёт, предназначенный для этой цели.
          </p>
        )}
        {error && (
          <p className="savings-goals__error" role="alert">
            {error}
          </p>
        )}
        <div className="savings-goals__actions">
          <button type="submit" disabled={saving}>
            {saving ? 'Сохраняем...' : editingId ? 'Сохранить' : 'Добавить цель'}
          </button>
          {editingId && (
            <button type="button" className="savings-goals__cancel" onClick={reset}>
              Отмена
            </button>
          )}
        </div>
      </form>

      {loading ? (
        <p>Загружаем цели...</p>
      ) : goals.length === 0 ? (
        <p className="savings-goals__empty">
          Целей пока нет. Создайте первую — например, на отпуск или крупную покупку.
        </p>
      ) : (
        <div className="savings-goals__list">
          {goals.map((goal) => {
            const progress = Math.min(
              100,
              (Number(goal.current_amount) / Number(goal.target_amount)) * 100,
            );
            const linkedAccount = accounts.find((account) => account.id === goal.account_id);
            return (
              <article className="savings-goal" key={goal.id}>
                <div className="savings-goal__top">
                  <div>
                    <h5>{goal.name}</h5>
                    {goal.target_date && (
                      <span>
                        Цель: {new Date(`${goal.target_date}T00:00:00`).toLocaleDateString('ru-RU')}
                      </span>
                    )}
                    {goal.account_id && (
                      <span className="savings-goal__account">
                        Счёт: {linkedAccount?.name ?? 'Привязанный счёт'}
                      </span>
                    )}
                  </div>
                  {(isHouseholdOwner || goal.created_by === user?.id) && (
                    <div className="savings-goal__actions">
                      <button type="button" onClick={() => edit(goal)}>
                        Изменить
                      </button>
                      <button
                        type="button"
                        aria-label={`Удалить цель ${goal.name}`}
                        onClick={() => void remove(goal)}
                      >
                        ×
                      </button>
                    </div>
                  )}
                </div>
                <div
                  className="savings-goal__track"
                  role="progressbar"
                  aria-label={`Прогресс цели ${goal.name}`}
                  aria-valuenow={Math.round(progress)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span style={{ width: `${progress}%` }} />
                </div>
                <div className="savings-goal__bottom">
                  <strong>
                    {money(Number(goal.current_amount), goal.currency)} из{' '}
                    {money(Number(goal.target_amount), goal.currency)}
                  </strong>
                  <span>{Math.round(progress)}%</span>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {confirmDialog}
    </section>
  );
};
