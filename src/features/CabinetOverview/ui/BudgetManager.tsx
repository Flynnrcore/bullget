import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '@/app/auth';
import { useActiveHousehold } from '@/app/household';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { useConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { CategoriesManager } from './CategoriesManager';
import './BudgetManager.css';

type Category = { id: string; name: string; color: string | null };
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

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumFractionDigits: 0 }).format(
    amount,
  );

const localDateString = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const dateAtDay = (year: number, month: number, day: number) =>
  new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));

const getAutomaticPeriod = (date: Date, firstDay: number, secondDay: number, cycleOffset = 0) => {
  const anchors: Date[] = [];
  for (let offset = -14; offset <= 14; offset += 1) {
    const base = new Date(date.getFullYear(), date.getMonth() + offset, 1);
    anchors.push(dateAtDay(base.getFullYear(), base.getMonth(), firstDay));
    anchors.push(dateAtDay(base.getFullYear(), base.getMonth(), secondDay));
  }
  const uniqueAnchors = anchors
    .filter(
      (anchor, index) =>
        anchors.findIndex((candidate) => localDateString(candidate) === localDateString(anchor)) ===
        index,
    )
    .sort((a, b) => a.getTime() - b.getTime());
  const current = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const index = uniqueAnchors.findIndex(
    (anchor, i) =>
      i < uniqueAnchors.length - 1 && anchor <= current && uniqueAnchors[i + 1] > current,
  );
  const safeIndex = Math.max(0, Math.min(uniqueAnchors.length - 2, index + cycleOffset));
  const start = uniqueAnchors[safeIndex];
  const end = new Date(uniqueAnchors[safeIndex + 1]);
  end.setDate(end.getDate() - 1);
  return { start: localDateString(start), end: localDateString(end) };
};

type BudgetManagerProps = { refreshKey: number; currencies: string[] };

export const BudgetManager = ({ refreshKey, currencies }: BudgetManagerProps) => {
  const { confirm, confirmDialog } = useConfirmDialog();
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const now = new Date();
  const [todayKey, setTodayKey] = useState(() => localDateString(new Date()));
  const [month, setMonth] = useState(
    () => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
  );
  const [periodMode, setPeriodMode] = useState<'monthly' | 'automatic' | 'custom'>('automatic');
  const [firstPayday, setFirstPayday] = useState(5);
  const [secondPayday, setSecondPayday] = useState(20);
  const [savingPeriodSettings, setSavingPeriodSettings] = useState(false);
  const [periodSettingsLoaded, setPeriodSettingsLoaded] = useState(false);
  const [automaticPeriodOffset, setAutomaticPeriodOffset] = useState(0);
  const [customStart, setCustomStart] = useState(() =>
    localDateString(new Date(now.getFullYear(), now.getMonth(), 20)),
  );
  const [customEnd, setCustomEnd] = useState(() =>
    localDateString(new Date(now.getFullYear(), now.getMonth() + 1, 5)),
  );
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<BudgetCard[]>([]);
  const [actualExpensesByCurrency, setActualExpensesByCurrency] = useState<Record<string, number>>(
    {},
  );
  const [actualIncomeByCurrency, setActualIncomeByCurrency] = useState<Record<string, number>>({});
  const [canManageBudgets, setCanManageBudgets] = useState(false);
  const [currency, setCurrency] = useState('RUB');
  const [categoryId, setCategoryId] = useState('');
  const [limit, setLimit] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const monthStart = useMemo(() => {
    const [year, value] = month.split('-').map(Number);
    return new Date(year, value - 1, 1);
  }, [month]);
  const monthEnd = useMemo(
    () => new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0),
    [monthStart],
  );
  const automaticPeriod = useMemo(
    () =>
      getAutomaticPeriod(
        new Date(`${todayKey}T00:00:00`),
        firstPayday,
        secondPayday,
        automaticPeriodOffset,
      ),
    [todayKey, firstPayday, secondPayday, automaticPeriodOffset],
  );
  const monthStartText =
    periodMode === 'monthly'
      ? localDateString(monthStart)
      : periodMode === 'automatic'
        ? automaticPeriod.start
        : customStart;
  const monthEndText =
    periodMode === 'monthly'
      ? localDateString(monthEnd)
      : periodMode === 'automatic'
        ? automaticPeriod.end
        : customEnd;
  const periodStart = useMemo(() => new Date(`${monthStartText}T00:00:00`), [monthStartText]);
  const periodEndExclusive = useMemo(() => {
    const end = new Date(`${monthEndText}T00:00:00`);
    end.setDate(end.getDate() + 1);
    return end;
  }, [monthEndText]);

  const today = new Date();
  const daysRemaining =
    today < periodStart
      ? Math.max(1, Math.ceil((periodEndExclusive.getTime() - periodStart.getTime()) / 86400000))
      : today >= periodEndExclusive
        ? 0
        : Math.max(1, Math.ceil((periodEndExclusive.getTime() - today.getTime()) / 86400000));
  const currencySummaries = useMemo(() => {
    const allCurrencies = new Set([
      ...budgets.map((budget) => budget.currency),
      ...Object.keys(actualExpensesByCurrency),
      ...Object.keys(actualIncomeByCurrency),
    ]);
    return Array.from(allCurrencies)
      .sort()
      .map((itemCurrency) => {
        const planned = budgets
          .filter((budget) => budget.currency === itemCurrency)
          .reduce((sum, budget) => sum + Number(budget.amount_limit), 0);
        const actual = actualExpensesByCurrency[itemCurrency] ?? 0;
        const income = actualIncomeByCurrency[itemCurrency] ?? 0;
        const net = income - actual;
        const remaining = planned - actual;
        return {
          currency: itemCurrency,
          planned,
          actual,
          income,
          net,
          remaining,
          daily: daysRemaining > 0 ? Math.max(0, remaining) / daysRemaining : 0,
        };
      });
  }, [budgets, actualExpensesByCurrency, actualIncomeByCurrency, daysRemaining]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const nextTodayKey = localDateString(new Date());
      setTodayKey((current) => (current === nextTodayKey ? current : nextTodayKey));
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    // Reset household-scoped settings before loading the newly selected household.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPeriodSettingsLoaded(false);
    setFirstPayday(5);
    setSecondPayday(20);
    setAutomaticPeriodOffset(0);
    setBudgets([]);
    setActualExpensesByCurrency({});
  }, [activeHouseholdId]);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      if (!activeHouseholdId) {
        setHouseholdId(null);
        setBudgets([]);
        setCategories([]);
        return;
      }
      setHouseholdId(activeHouseholdId);

      if (
        periodMode !== 'monthly' &&
        (!monthStartText || !monthEndText || monthStartText > monthEndText)
      ) {
        throw new Error('Дата окончания периода должна быть не раньше даты начала.');
      }
      const periodStartIso = periodStart.toISOString();
      const periodEndIso = periodEndExclusive.toISOString();
      const [categoryResult, budgetResult, transactionResult, membershipResult, settingsResult] =
        await Promise.all([
          supabase
            .from('categories')
            .select('id, name, color')
            .in('kind', ['expense', 'income'])
            .or(`household_id.is.null,household_id.eq.${activeHouseholdId}`)
            .order('name'),
          supabase
            .from('budgets')
            .select('id, category_id, name, amount_limit, currency, starts_on, ends_on')
            .eq('household_id', activeHouseholdId)
            .eq('period', periodMode === 'monthly' ? 'monthly' : 'custom')
            .eq('starts_on', monthStartText)
            .eq('ends_on', monthEndText),
          supabase
            .from('transactions')
            .select('kind, category_id, amount, currency')
            .eq('household_id', activeHouseholdId)
            .eq('kind', 'expense')
            .gte('occurred_at', periodStartIso)
            .lt('occurred_at', periodEndIso),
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
      if (categoryResult.error) throw categoryResult.error;
      if (budgetResult.error) throw budgetResult.error;
      if (transactionResult.error) throw transactionResult.error;
      if (membershipResult.error) throw membershipResult.error;
      setCanManageBudgets(
        membershipResult.data.role === 'owner' || membershipResult.data.can_manage_budgets,
      );
      if (settingsResult.error) throw settingsResult.error;
      setFirstPayday(settingsResult.data?.first_payday ?? 5);
      setSecondPayday(settingsResult.data?.second_payday ?? 20);
      setPeriodSettingsLoaded(true);

      const categoryRows = (categoryResult.data ?? []) as Category[];
      const visibleBudgets = ((budgetResult.data ?? []) as Budget[]).filter(
        (budget) => !budget.ends_on || budget.ends_on >= monthStartText,
      );
      const spentByKey = new Map<string, number>();
      for (const transaction of transactionResult.data ?? []) {
        if (!transaction.category_id) continue;
        const key = `${transaction.category_id}:${transaction.currency}`;
        spentByKey.set(key, (spentByKey.get(key) ?? 0) + Number(transaction.amount));
      }
      setCategories(categoryRows);
      const expensesByCurrency: Record<string, number> = {};
      const incomeByCurrency: Record<string, number> = {};
      for (const transaction of transactionResult.data ?? []) {
        const totals = transaction.kind === 'income' ? incomeByCurrency : expensesByCurrency;
        totals[transaction.currency] =
          (totals[transaction.currency] ?? 0) + Number(transaction.amount);
      }
      setActualExpensesByCurrency(expensesByCurrency);
      setActualIncomeByCurrency(incomeByCurrency);
      setBudgets(
        visibleBudgets.map((budget) => ({
          ...budget,
          categoryName:
            categoryRows.find((category) => category.id === budget.category_id)?.name ??
            budget.name,
          spent: spentByKey.get(`${budget.category_id}:${budget.currency}`) ?? 0,
        })),
      );
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Не удалось загрузить бюджеты.'));
    } finally {
      setLoading(false);
    }
  }, [
    user,
    activeHouseholdId,
    periodMode,
    periodStart,
    periodEndExclusive,
    monthEndText,
    monthStartText,
  ]);

  useEffect(() => {
    // Async request owns loading and result state; updates follow the network response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey, revision]);

  useEffect(() => {
    if (currencies.length > 0 && !currencies.includes(currency)) {
      // Keep the controlled selection valid when available currencies change.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCurrency(currencies[0]);
    }
  }, [currencies, currency]);

  const savePeriodSettings = async () => {
    if (!householdId) return;
    if (
      !Number.isInteger(firstPayday) ||
      !Number.isInteger(secondPayday) ||
      firstPayday < 1 ||
      firstPayday > 31 ||
      secondPayday < 1 ||
      secondPayday > 31
    ) {
      setError('Укажите для каждой выплаты целый день месяца от 1 до 31.');
      return;
    }
    if (firstPayday === secondPayday) {
      setError('Дни двух выплат должны отличаться.');
      return;
    }
    setSavingPeriodSettings(true);
    setError(null);
    const { error: settingsError } = await supabase.from('household_budget_period_settings').upsert(
      {
        household_id: householdId,
        first_payday: firstPayday,
        second_payday: secondPayday,
        updated_by: user?.id,
      },
      { onConflict: 'household_id' },
    );
    if (settingsError) setError(getErrorMessage(settingsError));
    else {
      setAutomaticPeriodOffset(0);
      if (periodMode === 'automatic') setRevision((value) => value + 1);
    }
    setSavingPeriodSettings(false);
  };

  const resetForm = () => {
    setEditingId(null);
    setCategoryId('');
    setLimit('');
    setError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(limit);
    if (
      periodMode !== 'monthly' &&
      (!monthStartText || !monthEndText || monthStartText > monthEndText)
    ) {
      setError('Проверьте даты периода: окончание не может быть раньше начала.');
      return;
    }
    if (!user || !householdId || !Number.isFinite(amount) || amount <= 0) {
      setError('Укажите лимит больше нуля.');
      return;
    }
    const selectedCategory = categories.find((category) => category.id === categoryId);
    if (!editingId && !selectedCategory) {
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
        const duplicate = budgets.some(
          (budget) => budget.category_id === categoryId && budget.currency === currency,
        );
        if (duplicate)
          throw new Error('Для этой категории и валюты бюджет на выбранный период уже существует.');
        const { error: insertError } = await supabase.from('budgets').insert({
          household_id: householdId,
          category_id: categoryId,
          created_by: user.id,
          name: selectedCategory?.name ?? 'Бюджет',
          amount_limit: amount,
          currency,
          period: periodMode === 'monthly' ? 'monthly' : 'custom',
          visibility: 'shared',
          starts_on: monthStartText,
          ends_on: monthEndText,
        });
        if (insertError) throw insertError;
      }
      resetForm();
      setRevision((value) => value + 1);
    } catch (saveError) {
      setError(getErrorMessage(saveError, 'Не удалось сохранить бюджет.'));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (budget: BudgetCard) => {
    setEditingId(budget.id);
    setCategoryId(budget.category_id);
    setCurrency(budget.currency);
    setLimit(String(budget.amount_limit));
    setError(null);
  };

  const handleDelete = async (budget: BudgetCard) => {
    if (
      !(await confirm({
        title: 'Удалить лимит?',
        message: `Лимит «${budget.categoryName}» за период ${budget.starts_on} — ${budget.ends_on ?? 'без даты окончания'} будет удалён.`,
        confirmLabel: 'Удалить',
      }))
    )
      return;
    setError(null);
    const { error: deleteError } = await supabase.from('budgets').delete().eq('id', budget.id);
    if (deleteError) {
      setError(getErrorMessage(deleteError));
      return;
    }
    if (editingId === budget.id) resetForm();
    setRevision((value) => value + 1);
  };

  const availableCategories = categories.filter(
    (category) =>
      !budgets.some(
        (budget) => budget.category_id === category.id && budget.currency === currency,
      ) || budgets.some((budget) => budget.id === editingId),
  );

  return (
    <section className="budget-manager">
      <div className="budget-manager__header">
        <div>
          <h4>Бюджеты по категориям</h4>
          <p>Планируйте расходы на календарный месяц или свой зарплатный период.</p>
        </div>
        <div className="budget-manager__period-controls">
          <select
            aria-label="Тип периода"
            value={periodMode}
            onChange={(event) => {
              const nextMode = event.target.value as 'monthly' | 'automatic' | 'custom';
              if (nextMode === 'custom' && periodMode !== 'custom') {
                setCustomStart(monthStartText);
                setCustomEnd(monthEndText);
              }
              if (nextMode === 'automatic' && periodMode !== 'automatic')
                setAutomaticPeriodOffset(0);
              setPeriodMode(nextMode);
              resetForm();
            }}
          >
            <option value="monthly">Календарный месяц</option>
            <option value="automatic">Автоматически по выплатам</option>
            <option value="custom">Вручную</option>
          </select>
          {periodMode === 'monthly' ? (
            <input
              aria-label="Месяц бюджетов"
              type="month"
              value={month}
              required
              onChange={(event) => {
                setMonth(event.target.value);
                resetForm();
              }}
            />
          ) : periodMode === 'automatic' ? (
            <div className="budget-manager__automatic-navigation">
              <button
                type="button"
                aria-label="Предыдущий зарплатный период"
                onClick={() => setAutomaticPeriodOffset((value) => value - 1)}
              >
                ←
              </button>
              <span className="budget-manager__active-period">
                {monthStartText} — {monthEndText}
              </span>
              <button
                type="button"
                aria-label="Следующий зарплатный период"
                onClick={() => setAutomaticPeriodOffset((value) => value + 1)}
              >
                →
              </button>
              {automaticPeriodOffset !== 0 && (
                <button
                  type="button"
                  className="budget-manager__current-period"
                  onClick={() => setAutomaticPeriodOffset(0)}
                >
                  Текущий
                </button>
              )}
            </div>
          ) : (
            <div className="budget-manager__date-range">
              <label>
                С{' '}
                <input
                  aria-label="Начало периода"
                  type="date"
                  value={customStart}
                  onChange={(event) => {
                    setCustomStart(event.target.value);
                    resetForm();
                  }}
                />
              </label>
              <label>
                По{' '}
                <input
                  aria-label="Конец периода"
                  type="date"
                  value={customEnd}
                  min={customStart}
                  onChange={(event) => {
                    setCustomEnd(event.target.value);
                    resetForm();
                  }}
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {canManageBudgets && (
        <details className="budget-manager__period-settings">
          <summary>Настроить зарплатный цикл</summary>
          <p>
            Укажите два дня выплат. Если такого числа нет в месяце, выплата считается последним днём
            месяца. Совпадающие даты в коротких месяцах объединяются. Настройки сохраняются для
            выбранного семейного бюджета.
          </p>
          <div className="budget-manager__payday-fields">
            <label>
              Первая выплата (день месяца)
              <input
                type="number"
                min="1"
                max="31"
                step="1"
                value={firstPayday}
                onChange={(event) =>
                  setFirstPayday(event.target.value === '' ? 0 : Number(event.target.value))
                }
              />
            </label>
            <label>
              Вторая выплата (день месяца)
              <input
                type="number"
                min="1"
                max="31"
                step="1"
                value={secondPayday}
                onChange={(event) =>
                  setSecondPayday(event.target.value === '' ? 0 : Number(event.target.value))
                }
              />
            </label>
            <button
              type="button"
              disabled={savingPeriodSettings || !periodSettingsLoaded}
              onClick={() => void savePeriodSettings()}
            >
              {savingPeriodSettings ? 'Сохраняем...' : 'Сохранить цикл'}
            </button>
          </div>
        </details>
      )}

      {currencySummaries.length > 0 && (
        <div className="budget-manager__summary" aria-label="Сводка плана на период">
          {currencySummaries.map((summary) => (
            <section className="budget-manager__summary-group" key={summary.currency}>
              <h5>{summary.currency}</h5>
              <div className="budget-manager__summary-grid">
                <article className="budget-manager__summary-item">
                  <span className="budget-manager__summary-currency">ЗАПЛАНИРОВАНО</span>
                  <strong>{money(summary.planned, summary.currency)}</strong>
                  <small>Сумма лимитов по категориям</small>
                </article>
                <article className="budget-manager__summary-item">
                  <span className="budget-manager__summary-currency">ДОХОД ЗА ПЕРИОД</span>
                  <strong>{money(summary.income, summary.currency)}</strong>
                  <small>Все поступления за выбранный период</small>
                </article>
                <article className="budget-manager__summary-item">
                  <span className="budget-manager__summary-currency">ФАКТИЧЕСКИЕ РАСХОДЫ</span>
                  <strong>{money(summary.actual, summary.currency)}</strong>
                  <small>Все расходы за выбранный период</small>
                </article>
                <article className="budget-manager__summary-item">
                  <span className="budget-manager__summary-currency">ОСТАНЕТСЯ ПОСЛЕ РАСХОДОВ</span>
                  <strong className={summary.net < 0 ? 'is-over' : ''}>
                    {money(summary.net, summary.currency)}
                  </strong>
                  <small>Доходы минус расходы за период</small>
                </article>
                <article className="budget-manager__summary-item">
                  <span className="budget-manager__summary-currency">ОСТАТОК ПЛАНА</span>
                  <strong className={summary.remaining < 0 ? 'is-over' : ''}>
                    {money(summary.remaining, summary.currency)}
                  </strong>
                  <small>План минус все фактические расходы</small>
                </article>
                <article className="budget-manager__summary-item">
                  <span className="budget-manager__summary-currency">БЕЗОПАСНО В ДЕНЬ</span>
                  <strong>{money(summary.daily, summary.currency)}</strong>
                  <small>
                    {daysRemaining > 0
                      ? `На ${daysRemaining} дн. до конца периода`
                      : 'Период завершён'}
                  </small>
                </article>
              </div>
            </section>
          ))}
        </div>
      )}

      {!canManageBudgets && (
        <p className="budget-manager__empty">
          У вас нет права изменять лимиты этого бюджета. Попросите владельца включить доступ
          «Бюджеты» в разделе «Семейный бюджет».
        </p>
      )}
      {canManageBudgets && (
        <form className="budget-manager__form" onSubmit={handleSubmit}>
          <h5>{editingId ? 'Изменить лимит' : 'Новый бюджет'}</h5>
          {!editingId && (
            <>
              <label>
                Категория
                <select
                  value={categoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                  required
                >
                  <option value="">Выберите категорию</option>
                  {availableCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Валюта
                <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
                  {(currencies.length ? currencies : ['RUB']).map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            Лимит на период
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
              placeholder="Например, 15000"
              required
            />
          </label>
          <div className="budget-manager__form-actions">
            <button type="submit" disabled={saving}>
              {saving ? 'Сохраняем...' : editingId ? 'Сохранить' : 'Добавить бюджет'}
            </button>
            {editingId && (
              <button type="button" className="budget-manager__cancel" onClick={resetForm}>
                Отмена
              </button>
            )}
          </div>
        </form>
      )}

      {error && (
        <p className="budget-manager__error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p>Загружаем бюджеты...</p>
      ) : budgets.length === 0 ? (
        <p className="budget-manager__empty">
          На выбранный период бюджетов пока нет. Создайте первый лимит выше.
        </p>
      ) : (
        <div className="budget-manager__list">
          {budgets.map((budget) => {
            const ratio = budget.amount_limit > 0 ? budget.spent / Number(budget.amount_limit) : 0;
            const percentage = Math.round(ratio * 100);
            const remaining = Number(budget.amount_limit) - budget.spent;
            const warning = ratio >= 0.8 && ratio <= 1;
            return (
              <article className="budget-card" key={budget.id}>
                <div className="budget-card__top">
                  <div>
                    <h5>{budget.categoryName}</h5>
                    <span>
                      {money(budget.spent, budget.currency)} из{' '}
                      {money(Number(budget.amount_limit), budget.currency)}
                    </span>
                  </div>
                  <div className="budget-card__actions">
                    {canManageBudgets && (
                      <button type="button" onClick={() => handleEdit(budget)}>
                        Изменить
                      </button>
                    )}
                    {canManageBudgets && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(budget)}
                        aria-label={`Удалить бюджет ${budget.categoryName}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
                <div
                  className="budget-card__track"
                  role="progressbar"
                  aria-valuenow={Math.min(percentage, 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span
                    className={ratio > 1 ? 'is-over' : ''}
                    style={{ width: `${Math.min(percentage, 100)}%` }}
                  />
                </div>
                <div className="budget-card__bottom">
                  <strong className={remaining < 0 ? 'is-over' : ''}>
                    {remaining >= 0
                      ? `Осталось ${money(remaining, budget.currency)}`
                      : `Превышение ${money(Math.abs(remaining), budget.currency)}`}
                  </strong>
                  <span>{percentage}%</span>
                </div>
                {warning && (
                  <p className="budget-card__warning">Внимание: использовано больше 80% лимита.</p>
                )}
                {ratio > 1 && (
                  <p className="budget-card__warning is-over">
                    Лимит превышен на {money(Math.abs(remaining), budget.currency)}.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
      <details className="budget-manager__category-settings">
        <summary>Настроить категории доходов и расходов</summary>
        <p>
          Категории используются при добавлении операций и настройке лимитов. Общие категории
          доступны всем участникам.
        </p>
        <CategoriesManager refreshKey={refreshKey} />
      </details>
      {confirmDialog}
    </section>
  );
};
