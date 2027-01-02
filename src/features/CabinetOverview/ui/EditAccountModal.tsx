import { useState, type FormEvent } from 'react';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { useConfirmDialog } from '@/shared/ui/ConfirmDialog';
import type { Account } from '../model/useCabinetData';
import './EditAccountModal.css';

type Props = {
  account: Account;
  onClose: () => void;
  onSaved: () => void;
};

export const EditAccountModal = ({ account, onClose, onSaved }: Props) => {
  const { confirm, confirmDialog } = useConfirmDialog();
  const [name, setName] = useState(account.name);
  const [visibility, setVisibility] = useState<Account['visibility']>(account.visibility);
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Укажите название счёта.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      if (account.visibility === 'shared' && visibility === 'private') {
        const [transactionsResult, recurringResult] = await Promise.all([
          supabase
            .from('transactions')
            .select('id', { count: 'exact', head: true })
            .or(`account_id.eq.${account.id},transfer_to_account_id.eq.${account.id}`)
            .eq('visibility', 'shared'),
          supabase
            .from('recurring_transactions')
            .select('id', { count: 'exact', head: true })
            .eq('account_id', account.id)
            .eq('visibility', 'shared'),
        ]);

        if (transactionsResult.error) throw transactionsResult.error;
        if (recurringResult.error) throw recurringResult.error;
        if ((transactionsResult.count ?? 0) > 0 || (recurringResult.count ?? 0) > 0) {
          throw new Error(
            'Сначала удалите или сделайте личными общие операции и регулярные платежи этого счёта. Иначе они останутся видны участникам бюджета.',
          );
        }
      }

      const { error: updateError } = await supabase
        .from('accounts')
        .update({ name: name.trim(), visibility })
        .eq('id', account.id);
      if (updateError) throw updateError;

      onSaved();
      onClose();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Не удалось сохранить счёт.');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveToggle = async () => {
    const nextArchived = !account.is_archived;
    const action = nextArchived ? 'архивировать' : 'восстановить';
    if (
      !(await confirm({
        title: `${nextArchived ? 'Архивировать' : 'Восстановить'} счёт?`,
        message: nextArchived
          ? `Счёт «${account.name}» исчезнет из активного списка, а новые операции по нему станут недоступны. История и баланс сохранятся.`
          : `Счёт «${account.name}» снова появится в активном списке и станет доступен для новых операций.`,
        confirmLabel: nextArchived ? 'В архив' : 'Восстановить',
        danger: nextArchived,
      }))
    )
      return;

    setArchiving(true);
    setError(null);
    try {
      const { error: updateError } = await supabase
        .from('accounts')
        .update({ is_archived: nextArchived })
        .eq('id', account.id);
      if (updateError) throw updateError;
      onSaved();
      onClose();
    } catch (archiveError) {
      setError(getErrorMessage(archiveError, `Не удалось ${action} счёт.`));
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div
      className="edit-account__backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving && !archiving) onClose();
      }}
    >
      <section
        className="edit-account"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-account-title"
      >
        <div className="edit-account__header">
          <h3 id="edit-account-title">Настройки счёта</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={saving || archiving}
            aria-label="Закрыть"
          >
            ×
          </button>
        </div>

        <form className="edit-account__form" onSubmit={handleSubmit}>
          <label>
            Название счёта
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              required
            />
          </label>
          <label>
            Видимость
            <select
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as Account['visibility'])}
            >
              <option value="shared">Общий — виден участникам бюджета</option>
              <option value="private">Личный — виден только владельцу</option>
            </select>
          </label>
          <p className="edit-account__hint">
            Валюта и баланс не редактируются: баланс автоматически рассчитывается по начальному
            значению и истории операций.
          </p>
          {error && (
            <p className="edit-account__error" role="alert">
              {error}
            </p>
          )}
          <p className="edit-account__hint">
            {account.is_archived
              ? 'Архивный счёт не участвует в новых операциях, но его история и баланс сохранены.'
              : 'Архивация скроет счёт из активного списка и запретит новые операции. История и баланс сохранятся.'}
          </p>
          <div className="edit-account__footer">
            <button
              type="button"
              className="edit-account__archive"
              onClick={handleArchiveToggle}
              disabled={saving || archiving}
            >
              {archiving ? 'Обновляем...' : account.is_archived ? 'Восстановить счёт' : 'В архив'}
            </button>
            <div>
              <button
                type="button"
                className="edit-account__cancel"
                onClick={onClose}
                disabled={saving || archiving}
              >
                Отмена
              </button>
              <button type="submit" className="edit-account__save" disabled={saving || archiving}>
                {saving ? 'Сохраняем...' : 'Сохранить'}
              </button>
            </div>
          </div>
        </form>
      </section>
      {confirmDialog}
    </div>
  );
};
