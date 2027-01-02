import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/app/auth';
import { useActiveHousehold } from '@/app/household';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import type { Account } from '../model/useCabinetData';
import './FinanceEntryForm.css';

type EntryKind = 'income' | 'expense' | 'transfer';
type Category = { id: string; name: string; kind: 'income' | 'expense' };

type FinanceEntryFormProps = {
  accounts: Account[];
  onSaved: () => void;
  initialMode?: 'transaction' | 'account';
  showModeTabs?: boolean;
};

export const FinanceEntryForm = ({
  accounts,
  onSaved,
  initialMode,
  showModeTabs = true,
}: FinanceEntryFormProps) => {
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [mode, setMode] = useState<'transaction' | 'account'>(
    initialMode ?? (accounts.length ? 'transaction' : 'account'),
  );
  const [initialModeResolved, setInitialModeResolved] = useState(accounts.length > 0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [kind, setKind] = useState<EntryKind>('expense');
  const [accountId, setAccountId] = useState('');
  const [transferToAccountId, setTransferToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [occurredAt, setOccurredAt] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  });
  const [accountName, setAccountName] = useState('');
  const [initialBalance, setInitialBalance] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [canManageAccounts, setCanManageAccounts] = useState(false);
  const [checkingAccountPermission, setCheckingAccountPermission] = useState(true);

  useEffect(() => {
    let active = true;
    const loadAccountPermission = async () => {
      if (!user || !activeHouseholdId) {
        setCanManageAccounts(false);
        setCheckingAccountPermission(false);
        return;
      }
      setCheckingAccountPermission(true);
      const { data, error: permissionError } = await supabase
        .from('household_members')
        .select('role, can_manage_accounts')
        .eq('household_id', activeHouseholdId)
        .eq('user_id', user.id)
        .single();
      if (!active) return;
      setCanManageAccounts(
        !permissionError && (data?.role === 'owner' || data?.can_manage_accounts === true),
      );
      setCheckingAccountPermission(false);
    };
    void loadAccountPermission();
    return () => {
      active = false;
    };
  }, [activeHouseholdId, user]);

  useEffect(() => {
    let active = true;
    const loadFormData = async () => {
      if (!activeHouseholdId) return;

      const { data, error: categoriesError } = await supabase
        .from('categories')
        .select('id, name, kind')
        .or(`household_id.is.null,household_id.eq.${activeHouseholdId}`)
        .order('name');
      if (categoriesError) throw categoriesError;
      if (active) {
        setHouseholdId(activeHouseholdId);
        setCategories((data ?? []) as Category[]);
      }
    };
    loadFormData().catch((loadError: unknown) => {
      if (active) setError(getErrorMessage(loadError, 'Не удалось загрузить категории'));
    });
    return () => {
      active = false;
    };
  }, [activeHouseholdId, user?.id]);

  useEffect(() => {
    if (!initialMode && accounts.length > 0 && !initialModeResolved) {
      // Resolve the default mode once accounts become available after initial loading.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode('transaction');
      setInitialModeResolved(true);
    }
  }, [accounts.length, initialModeResolved, initialMode]);

  useEffect(() => {
    if (!accountId || !accounts.some((account) => account.id === accountId)) {
      // Keep the selected account valid when the household account list changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAccountId(accounts[0]?.id ?? '');
    }
  }, [accounts, accountId]);

  useEffect(() => {
    if (
      kind === 'transfer' ||
      !categories.some((category) => category.id === categoryId && category.kind === kind)
    ) {
      // Clear a category incompatible with the selected operation kind.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCategoryId('');
    }
  }, [categories, categoryId, kind]);

  useEffect(() => {
    const source = accounts.find((account) => account.id === accountId);
    const validDestination = accounts.some(
      (account) =>
        account.id === transferToAccountId &&
        account.id !== accountId &&
        account.currency === source?.currency &&
        account.visibility === source?.visibility,
    );
    if (!validDestination) {
      // Transfer destinations must match the source account currency and visibility.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTransferToAccountId(
        accounts.find(
          (account) =>
            account.id !== accountId &&
            account.currency === source?.currency &&
            account.visibility === source?.visibility,
        )?.id ?? '',
      );
    }
  }, [accounts, accountId, transferToAccountId]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || !householdId) {
      setError('Не удалось определить пользователя или семейный бюджет. Перезайдите в аккаунт.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      if (mode === 'account') {
        const balance = Number(initialBalance);
        if (!accountName.trim() || !Number.isFinite(balance) || balance < 0) {
          throw new Error('Укажите название счёта и корректный начальный баланс.');
        }
        const { error: insertError } = await supabase.from('accounts').insert({
          household_id: householdId,
          owner_user_id: user.id,
          name: accountName.trim(),
          currency: 'RUB',
          balance,
          visibility: 'shared',
        });
        if (insertError) throw insertError;
        setAccountName('');
        setInitialBalance('0');
        setSuccess('Счёт создан.');
      } else {
        const numericAmount = Number(amount);
        if (!accountId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
          throw new Error('Выберите счёт и укажите сумму больше нуля.');
        }
        const selectedAccount = accounts.find((account) => account.id === accountId);
        if (!selectedAccount) throw new Error('Выбранный счёт не найден. Обновите страницу.');
        const destinationAccount =
          kind === 'transfer'
            ? accounts.find((account) => account.id === transferToAccountId)
            : null;
        if (
          kind === 'transfer' &&
          (!destinationAccount ||
            destinationAccount.id === selectedAccount.id ||
            destinationAccount.currency !== selectedAccount.currency ||
            destinationAccount.visibility !== selectedAccount.visibility)
        ) {
          throw new Error('Выберите счёт с такой же валютой и уровнем доступа.');
        }
        const { error: insertError } = await supabase.from('transactions').insert({
          household_id: householdId,
          account_id: accountId,
          transfer_to_account_id: destinationAccount?.id ?? null,
          category_id: kind === 'transfer' ? null : categoryId || null,
          created_by: user.id,
          kind,
          visibility:
            selectedAccount.visibility === 'private' || destinationAccount?.visibility === 'private'
              ? 'private'
              : 'shared',
          amount: numericAmount,
          currency: selectedAccount.currency,
          description: description.trim() || null,
          occurred_at: new Date(occurredAt).toISOString(),
        });
        if (insertError) throw insertError;
        setAmount('');
        setDescription('');
        setSuccess(kind === 'transfer' ? 'Перевод выполнен.' : 'Операция добавлена.');
      }
      onSaved();
    } catch (submitError) {
      setError(getErrorMessage(submitError, 'Не удалось сохранить данные.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="finance-entry">
      <div className="finance-entry__header">
        <h4>{mode === 'account' ? 'Добавить счёт' : 'Новая операция'}</h4>
        {showModeTabs && (
          <div className="finance-entry__tabs" role="group" aria-label="Тип данных">
            <button
              type="button"
              className={mode === 'transaction' ? 'is-active' : ''}
              onClick={() => {
                setMode('transaction');
                setError(null);
                setSuccess(null);
              }}
            >
              Операция
            </button>
            <button
              type="button"
              className={mode === 'account' ? 'is-active' : ''}
              onClick={() => {
                setMode('account');
                setError(null);
                setSuccess(null);
              }}
            >
              Счёт
            </button>
          </div>
        )}
      </div>

      <form className="finance-entry__form" onSubmit={handleSubmit}>
        {mode === 'account' ? (
          !canManageAccounts ? (
            <p className="finance-entry__hint">
              {checkingAccountPermission
                ? 'Проверяем права доступа...'
                : 'У вас нет права создавать счета в этом бюджете. Попросите владельца включить доступ «Счета» в разделе «Семья и доступ».'}
            </p>
          ) : (
            <>
              <label>
                Название счёта
                <input
                  value={accountName}
                  onChange={(event) => setAccountName(event.target.value)}
                  placeholder="Например, Основная карта"
                  maxLength={80}
                  required
                />
              </label>
              <label>
                Начальный баланс, ₽
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={initialBalance}
                  onChange={(event) => setInitialBalance(event.target.value)}
                  required
                />
              </label>
            </>
          )
        ) : accounts.length === 0 ? (
          <p className="finance-entry__hint">
            Сначала создайте счёт — на него будут записываться операции.
          </p>
        ) : (
          <>
            <div className="finance-entry__kind" role="group" aria-label="Тип операции">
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
              <button
                type="button"
                className={kind === 'transfer' ? 'is-active' : ''}
                disabled={
                  !accounts.some(
                    (account) =>
                      account.id !== accountId &&
                      account.currency ===
                        accounts.find((item) => item.id === accountId)?.currency &&
                      account.visibility ===
                        accounts.find((item) => item.id === accountId)?.visibility,
                  )
                }
                onClick={() => setKind('transfer')}
              >
                Перевод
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
            {kind === 'transfer' && (
              <label>
                На счёт
                <select
                  value={transferToAccountId}
                  onChange={(event) => setTransferToAccountId(event.target.value)}
                  required
                >
                  {accounts
                    .filter(
                      (account) =>
                        account.id !== accountId &&
                        account.currency ===
                          accounts.find((item) => item.id === accountId)?.currency &&
                        account.visibility ===
                          accounts.find((item) => item.id === accountId)?.visibility,
                    )
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              Сумма
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0"
                required
              />
            </label>
            {kind !== 'transfer' && (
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
            )}
            <label>
              Описание
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Например, Продукты"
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
          </>
        )}
        {error && (
          <p className="finance-entry__message finance-entry__message--error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="finance-entry__message" role="status">
            {success}
          </p>
        )}
        <button
          className="finance-entry__submit"
          type="submit"
          disabled={
            saving ||
            (mode === 'transaction' && accounts.length === 0) ||
            (mode === 'account' && (!canManageAccounts || checkingAccountPermission))
          }
        >
          {saving
            ? 'Сохраняем...'
            : mode === 'account'
              ? 'Создать счёт'
              : kind === 'transfer'
                ? 'Перевести'
                : 'Добавить операцию'}
        </button>
      </form>
    </section>
  );
};
