import type { ActivityLogEntry } from '@/features/CabinetOverview/model/useActivityLogPage';
import './ActivityLog.css';

type ActivityLogProps = {
  entries: ActivityLogEntry[];
  totalCount: number;
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
};

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const actionLabels: Record<ActivityLogEntry['action'], string> = {
  created: 'Создано',
  updated: 'Изменено',
  deleted: 'Удалено',
  archived: 'Перенесено в архив',
  restored: 'Восстановлено из архива',
};

const getString = (value: unknown) => (typeof value === 'string' ? value : '');
const getRecordTitle = (entry: ActivityLogEntry) => {
  const row = entry.after_data ?? entry.before_data ?? {};
  if (entry.entity_type === 'account') return getString(row.name) || 'Счёт';
  if (entry.entity_type === 'household') return getString(row.name) || 'Бюджет';

  const description = getString(row.description).trim();
  if (description) return description;
  if (row.kind === 'income') return 'Доход';
  if (row.kind === 'expense') return 'Расход';
  if (row.kind === 'transfer') return 'Перевод';
  return 'Операция';
};

const getAmount = (entry: ActivityLogEntry) => {
  if (entry.entity_type !== 'transaction') return null;
  const row = entry.after_data ?? entry.before_data ?? {};
  const amount = Number(row.amount);
  if (!Number.isFinite(amount)) return null;
  const currency = getString(row.currency) || 'RUB';
  try {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return amount.toLocaleString('ru-RU');
  }
};

const getEntityLabel = (entity: ActivityLogEntry['entity_type']) =>
  ({
    transaction: 'Операция',
    account: 'Счёт',
    household: 'Бюджет',
  })[entity];

export const ActivityLog = ({
  entries,
  totalCount,
  page,
  pageCount,
  onPageChange,
}: ActivityLogProps) => (
  <section className="activity-log">
    <div className="activity-log__heading">
      <h3>Журнал изменений</h3>
      <span>{totalCount}</span>
    </div>
    {entries.length === 0 ? (
      <p className="activity-log__empty">За выбранный период изменений пока нет.</p>
    ) : (
      <>
        <ol className="activity-log__list">
          {entries.map((entry) => (
            <li className="activity-log__item" key={entry.id}>
              <div className="activity-log__main">
                <div className="activity-log__title">
                  <strong>{getRecordTitle(entry)}</strong>
                  <span>{getEntityLabel(entry.entity_type)}</span>
                </div>
                <p>
                  {actionLabels[entry.action]} ·{' '}
                  {entry.actor?.display_name || (entry.actor_id ? 'Участник бюджета' : 'Система')}
                </p>
                <time dateTime={entry.created_at}>
                  {dateFormatter.format(new Date(entry.created_at))}
                </time>
              </div>
              {getAmount(entry) && (
                <strong className="activity-log__amount">{getAmount(entry)}</strong>
              )}
            </li>
          ))}
        </ol>
        {pageCount > 1 && (
          <nav className="activity-log__pagination" aria-label="Страницы журнала активности">
            <button
              type="button"
              onClick={() => onPageChange(Math.max(0, page - 1))}
              disabled={page === 0}
            >
              Назад
            </button>
            <span>
              Страница {page + 1} из {pageCount}
            </span>
            <button
              type="button"
              onClick={() => onPageChange(Math.min(pageCount - 1, page + 1))}
              disabled={page >= pageCount - 1}
            >
              Далее
            </button>
          </nav>
        )}
      </>
    )}
  </section>
);
