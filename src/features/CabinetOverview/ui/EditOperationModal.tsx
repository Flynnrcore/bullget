import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/app/auth';
import { useActiveHousehold } from '@/app/household';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import type { Account, CabinetOperation } from '../model/useCabinetData';
import './EditOperationModal.css';

type Category = { id: string; name: string; kind: 'income' | 'expense' };
type Props = {
  operation: CabinetOperation;
  accounts: Account[];
  onClose: () => void;
  onSaved: () => void;
};

const toLocalDateTime = (value: string) => {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};

export const EditOperationModal = ({ operation, accounts, onClose, onSaved }: Props) => {
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [categories, setCategories] = useState<Category[]>([]);
  const [kind, setKind] = useState<'income' | 'expense'>(
    operation.kind === 'income' ? 'income' : 'expense',
  );
  const [accountId, setAccountId] = useState(operation.accountId || accounts[0]?.id || '');
  const [categoryId, setCategoryId] = useState(operation.categoryId ?? '');
  const [amount, setAmount] = useState(String(operation.amount));
  const [description, setDescription] = useState(
    operation.description === operation.accountName ? '' : operation.description,
  );
  const [occurredAt, setOccurredAt] = useState(toLocalDateTime(operation.date));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadCategories = async () => {
      if (!activeHouseholdId) return;
      const { data, error: categoriesError } = await supabase
        .from('categories')
        .select('id, name, kind')
        .or(`household_id.is.null,household_id.eq.${activeHouseholdId}`)
        .order('name');
      if (categoriesError) throw categoriesError;
      if (active) setCategories((data ?? []) as Category[]);
    };
    loadCategories().catch((loadError: unknown) => {
      if (active) setError(getErrorMessage(loadError, 'Не удалось загрузить категории'));
    });
    return () => {
      active = false;
    };
  }, [activeHouseholdId]);

  useEffect(() => {
    if (
      categories.length > 0 &&
      categoryId &&
      !categories.some((category) => category.id === categoryId && category.kind === kind)
    ) {
      // The selected category may no longer match the operation kind.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCategoryId('');
    }
  }, [categories, categoryId, kind]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) {
      setError('Сессия завершена. Войдите в аккаунт повторно.');
      return;
    }
    const numericAmount = Number(amount);
    const selectedAccount = accounts.find((account) => account.id === accountId);
    if (!selectedAccount || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Выберите счёт и укажите сумму больше нуля.');
      return;
    }
    setSaving(true);
    setError(null);
    const { error: updateError } = await supabase
      .from('transactions')
      .update({
        account_id: accountId,
        category_id: categoryId || null,
        kind,
        amount: numericAmount,
        currency: selectedAccount.currency,
        visibility: selectedAccount.visibility,
        description: description.trim() || null,
        occurred_at: new Date(occurredAt).toISOString(),
      })
      .eq('id', operation.id);
    setSaving(false);
    if (updateError) {
      setError(getErrorMessage(updateError));
      return;
    }
    onSaved();
    onClose();
  };

  return (
    <div
      className="edit-operation__backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <section
        className="edit-operation"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-operation-title"
      >
        <div className="edit-operation__header">
          <h3 id="edit-operation-title">Редактировать операцию</h3>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Закрыть">
            ×
          </button>
        </div>
        <form className="edit-operation__form" onSubmit={handleSubmit}>
          <div className="edit-operation__kind">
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
          <label>
            Счёт
            <select
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              required
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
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
              onChange={(event) => setAmount(event.target.value)}
              required
            />
          </label>
          <label>
            Категория
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="">Без категории</option>
              {categories
                .filter((category) => category.kind === kind)
                .map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Описание
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
            />
          </label>
          <label>
            Дата и время
            <input
              type="datetime-local"
              value={occurredAt}
              onChange={(event) => setOccurredAt(event.target.value)}
              required
            />
          </label>
          {error && (
            <p className="edit-operation__error" role="alert">
              {error}
            </p>
          )}
          <div className="edit-operation__footer">
            <button
              type="button"
              className="edit-operation__cancel"
              onClick={onClose}
              disabled={saving}
            >
              Отмена
            </button>
            <button
              type="submit"
              className="edit-operation__save"
              disabled={saving || accounts.length === 0}
            >
              {saving ? 'Сохраняем...' : 'Сохранить'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
