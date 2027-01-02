import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/app/auth';
import { useActiveHousehold } from '@/app/household';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { useConfirmDialog } from '@/shared/ui/ConfirmDialog';
import './RecurringTransactions.css';

type Account = { id: string; name: string; currency: string; visibility: 'shared' | 'private' };
type Category = { id: string; name: string; kind: 'income' | 'expense' };
type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
type Item = {
  id: string;
  account_id: string;
  category_id: string | null;
  kind: 'income' | 'expense';
  amount: number;
  currency: string;
  description: string | null;
  frequency: Frequency;
  next_occurrence: string;
  is_active: boolean;
  last_error: string | null;
};
type Props = { refreshKey: number; onProcessed: () => void };
const labels: Record<Frequency, string> = {
  daily: 'Каждый день',
  weekly: 'Каждую неделю',
  monthly: 'Каждый месяц',
  yearly: 'Каждый год',
};
const localToday = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
};
const money = (n: number, c: string) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: c,
    maximumFractionDigits: 2,
  }).format(n);

export const RecurringTransactions = ({ refreshKey, onProcessed }: Props) => {
  const { confirm, confirmDialog } = useConfirmDialog();
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [frequency, setFrequency] = useState<Frequency>('monthly');
  const [nextOccurrence, setNextOccurrence] = useState(localToday);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      if (!activeHouseholdId) {
        setHouseholdId(null);
        setAccounts([]);
        setCategories([]);
        setItems([]);
        return;
      }
      setHouseholdId(activeHouseholdId);

      const [a, c, r] = await Promise.all([
        supabase
          .from('accounts')
          .select('id, name, currency, visibility')
          .eq('household_id', activeHouseholdId)
          .eq('is_archived', false)
          .order('created_at'),
        supabase
          .from('categories')
          .select('id, name, kind')
          .or('household_id.is.null,household_id.eq.' + activeHouseholdId)
          .order('name'),
        supabase
          .from('recurring_transactions')
          .select(
            'id, account_id, category_id, kind, amount, currency, description, frequency, next_occurrence, is_active, last_error',
          )
          .eq('household_id', activeHouseholdId)
          .order('next_occurrence'),
      ]);
      if (a.error) throw a.error;
      if (c.error) throw c.error;
      if (r.error) throw r.error;
      setAccounts((a.data ?? []) as Account[]);
      setCategories((c.data ?? []) as Category[]);
      setItems((r.data ?? []) as Item[]);
    } catch (e) {
      setError(getErrorMessage(e, 'Не удалось загрузить расписания.'));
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
    if (!accounts.some((a) => a.id === accountId)) {
      // Keep the selected account valid when the account list changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAccountId(accounts[0]?.id ?? '');
    }
  }, [accounts, accountId]);

  const reset = () => {
    setEditingId(null);
    setKind('expense');
    setCategoryId('');
    setAmount('');
    setDescription('');
    setFrequency('monthly');
    setNextOccurrence(localToday());
    setError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const account = accounts.find((a) => a.id === accountId);
    const value = Number(amount);
    if (
      !user ||
      !householdId ||
      !account ||
      !Number.isFinite(value) ||
      value <= 0 ||
      !nextOccurrence
    ) {
      setError('Выберите активный счёт, укажите сумму больше нуля и дату.');
      return;
    }
    const category = categories.find((c) => c.id === categoryId && c.kind === kind);
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        account_id: account.id,
        category_id: category?.id ?? null,
        kind,
        visibility: account.visibility,
        amount: value,
        currency: account.currency,
        description: description.trim() || null,
        frequency,
        next_occurrence: nextOccurrence,
      };
      const result = editingId
        ? await supabase.from('recurring_transactions').update(payload).eq('id', editingId)
        : await supabase
            .from('recurring_transactions')
            .insert({ ...payload, household_id: householdId, created_by: user.id });
      if (result.error) throw result.error;
      reset();
      setNotice(editingId ? 'Расписание обновлено.' : 'Расписание создано.');
      setRevision((v) => v + 1);
    } catch (e) {
      setError(getErrorMessage(e, 'Не удалось сохранить расписание.'));
    } finally {
      setSaving(false);
    }
  };

  const edit = (item: Item) => {
    setEditingId(item.id);
    setKind(item.kind);
    setAccountId(item.account_id);
    setCategoryId(item.category_id ?? '');
    setAmount(String(item.amount));
    setDescription(item.description ?? '');
    setFrequency(item.frequency);
    setNextOccurrence(item.next_occurrence);
    setError(null);
    setNotice(null);
  };

  const remove = async (item: Item) => {
    if (
      !(await confirm({
        title: 'Удалить расписание?',
        message:
          'Расписание больше не будет создавать операции. Уже созданные операции останутся в истории.',
        confirmLabel: 'Удалить',
      }))
    )
      return;
    const { error: e } = await supabase.from('recurring_transactions').delete().eq('id', item.id);
    if (e) {
      setError(getErrorMessage(e));
      return;
    }
    if (editingId === item.id) reset();
    setRevision((v) => v + 1);
  };

  const toggle = async (item: Item) => {
    const { error: e } = await supabase
      .from('recurring_transactions')
      .update({ is_active: !item.is_active })
      .eq('id', item.id);
    if (e) {
      setError(getErrorMessage(e));
      return;
    }
    setRevision((v) => v + 1);
  };

  const process = async (item: Item) => {
    setProcessingId(item.id);
    setError(null);
    setNotice(null);
    try {
      const { data, error: e } = await supabase.rpc('process_recurring_transaction', {
        target_id: item.id,
      });
      if (e) throw e;
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.processed) throw new Error('Дата следующей операции ещё не наступила.');
      setNotice('Операция проведена, баланс счёта обновлён.');
      setRevision((v) => v + 1);
      onProcessed();
    } catch (e) {
      setError(getErrorMessage(e, 'Не удалось провести операцию.'));
    } finally {
      setProcessingId(null);
    }
  };

  const ordered = [...items].sort(
    (a, b) =>
      Number(b.is_active) - Number(a.is_active) ||
      a.next_occurrence.localeCompare(b.next_occurrence),
  );
  const today = localToday();

  return (
    <section className="recurring-manager">
      <div className="recurring-manager__intro">
        <h3>Повторяющиеся платежи и поступления</h3>
        <p>
          Операции проводятся автоматически каждый час, когда наступает срок. Кнопка «Провести»
          позволяет запустить ближайшую операцию вручную.
        </p>
      </div>
      <form className="recurring-form" onSubmit={submit}>
        <h4>{editingId ? 'Изменить расписание' : 'Новое расписание'}</h4>
        <div className="recurring-form__kind">
          <button
            type="button"
            className={kind === 'expense' ? 'is-active' : ''}
            onClick={() => setKind('expense')}
          >
            Расход
          </button>
          <button
            type="button"
            className={kind === 'income' ? 'is-active' : ''}
            onClick={() => setKind('income')}
          >
            Доход
          </button>
        </div>
        <div className="recurring-form__grid">
          <label>
            Счёт
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
              <option value="">Выберите счёт</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.currency}
                </option>
              ))}
            </select>
          </label>
          <label>
            Категория
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Без категории</option>
              {categories
                .filter((c) => c.kind === kind)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Сумма
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </label>
          <label>
            Периодичность
            <select value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
              {Object.entries(labels).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Следующая дата
            <input
              type="date"
              value={nextOccurrence}
              onChange={(e) => setNextOccurrence(e.target.value)}
              required
            />
          </label>
          <label>
            Описание
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              placeholder="Например, аренда"
            />
          </label>
        </div>
        {error && (
          <p className="recurring-manager__error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="recurring-manager__notice" role="status">
            {notice}
          </p>
        )}
        <div className="recurring-form__actions">
          <button type="submit" disabled={saving || accounts.length === 0}>
            {saving ? 'Сохраняем...' : editingId ? 'Сохранить' : 'Добавить расписание'}
          </button>
          {editingId && (
            <button type="button" className="is-secondary" onClick={reset}>
              Отмена
            </button>
          )}
        </div>
        {accounts.length === 0 && (
          <p className="recurring-manager__hint">Для регулярных операций нужен активный счёт.</p>
        )}
      </form>
      <div className="recurring-list">
        <div className="recurring-list__heading">
          <h4>Ваши расписания</h4>
          <span>{items.length}</span>
        </div>
        {loading ? (
          <p>Загружаем расписания...</p>
        ) : ordered.length === 0 ? (
          <p className="recurring-manager__empty">Регулярных операций пока нет.</p>
        ) : (
          ordered.map((item) => {
            const account = accounts.find((a) => a.id === item.account_id);
            const category = categories.find((c) => c.id === item.category_id);
            const due = item.next_occurrence <= today;
            return (
              <article
                className={'recurring-card' + (item.is_active ? '' : ' is-paused')}
                key={item.id}
              >
                <div className="recurring-card__main">
                  <span className={'recurring-card__type recurring-card__type--' + item.kind}>
                    {item.kind === 'expense' ? 'Расход' : 'Доход'}
                  </span>
                  <div className="recurring-card__details">
                    <strong>{item.description || category?.name || 'Регулярная операция'}</strong>
                    <span>
                      {account?.name ?? 'Счёт недоступен'} · {labels[item.frequency]}
                    </span>
                    <span>
                      Следующая дата:{' '}
                      {new Date(item.next_occurrence + 'T00:00:00').toLocaleDateString('ru-RU')}
                    </span>
                    {item.last_error && (
                      <span className="recurring-manager__error" role="status">
                        Ошибка автопроведения:{' '}
                        {getErrorMessage(
                          item.last_error,
                          'Не удалось автоматически провести операцию.',
                        )}
                      </span>
                    )}
                  </div>
                  <strong className={'recurring-card__amount recurring-card__amount--' + item.kind}>
                    {money(Number(item.amount), item.currency)}
                  </strong>
                </div>
                <div className="recurring-card__actions">
                  {item.is_active && due && (
                    <button
                      type="button"
                      disabled={processingId === item.id}
                      onClick={() => void process(item)}
                    >
                      {processingId === item.id ? 'Проводим...' : 'Провести'}
                    </button>
                  )}
                  <button type="button" onClick={() => edit(item)}>
                    Изменить
                  </button>
                  <button type="button" onClick={() => void toggle(item)}>
                    {item.is_active ? 'Приостановить' : 'Возобновить'}
                  </button>
                  <button type="button" className="is-danger" onClick={() => void remove(item)}>
                    Удалить
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>
      {confirmDialog}
    </section>
  );
};
