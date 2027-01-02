import { useMemo, useState } from 'react';
import { CategoryBadge } from '@/shared/ui/CategoryBadge';
import { financeCategories, type FinanceCategoryId } from '@/shared/model/financeCategories';
import type { CabinetOperation } from '@/features/CabinetOverview/model/useCabinetData';
import './LatestOperations.css';

type LatestOperationsProps = {
  operations: CabinetOperation[];
  onEdit: (operation: CabinetOperation) => void;
  onDelete: (operation: CabinetOperation) => void;
  title?: string;
  pagination?: { page: number; pageCount: number; onPageChange: (page: number) => void };
};

const PAGE_SIZE = 20;

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
});

const categoryIds = Object.keys(financeCategories) as FinanceCategoryId[];
const categoryByLabel = new Map(
  categoryIds.map((id) => [financeCategories[id].label.toLocaleLowerCase('ru-RU'), id]),
);

const currencyFormatters = new Map<string, Intl.NumberFormat>();

const resolveCategory = (name: string): FinanceCategoryId =>
  categoryByLabel.get(name.trim().toLocaleLowerCase('ru-RU')) ?? 'other';

const getAmountFormatter = (currency: string) => {
  let formatter = currencyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
      signDisplay: 'always',
    });
    currencyFormatters.set(currency, formatter);
  }
  return formatter;
};

const formatOperationDate = (date: string) => dateFormatter.format(new Date(date));

export const LatestOperations = ({
  operations,
  onEdit,
  onDelete,
  title = 'Последние операции',
  pagination,
}: LatestOperationsProps) => {
  const operationsKey = operations.map((operation) => operation.id).join('|');
  const [localPageState, setLocalPageState] = useState({ key: '', page: 0 });
  const requestedLocalPage = localPageState.key === operationsKey ? localPageState.page : 0;
  const pageCount = pagination?.pageCount ?? Math.ceil(operations.length / PAGE_SIZE);
  const localPage = Math.min(requestedLocalPage, Math.max(0, pageCount - 1));
  const page = pagination?.page ?? localPage;
  const visibleOperations = useMemo(
    () => (pagination ? operations : operations.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)),
    [operations, page, pagination],
  );
  const changePage = (nextPage: number) => {
    if (pagination) pagination.onPageChange(nextPage);
    else setLocalPageState({ key: operationsKey, page: nextPage });
  };

  return (
    <section className="latest-operations">
      <h4>{title}</h4>
      {operations.length === 0 ? (
        <p className="latest-operations__empty">За выбранный период операций пока нет.</p>
      ) : (
        <>
          <ul className="latest-operations__list">
            {visibleOperations.map((operation) => {
              const category = resolveCategory(
                operation.kind === 'transfer' ? 'Перевод' : operation.categoryName,
              );
              const signedAmount =
                operation.kind === 'expense' || operation.kind === 'transfer'
                  ? -operation.amount
                  : operation.amount;
              const operationDescription =
                operation.kind === 'transfer'
                  ? `${operation.accountName} → ${operation.transferToAccountName}`
                  : operation.description;

              return (
                <li className="latest-operations__item" key={operation.id}>
                  <CategoryBadge category={category} size="medium" />
                  <div className="latest-operations__details">
                    <span className="latest-operations__category">
                      {operation.kind === 'transfer'
                        ? 'Перевод между счетами'
                        : operation.categoryName}
                    </span>
                    <span className="latest-operations__meta">
                      <span className="latest-operations__organization">
                        {operationDescription}
                      </span>
                      <time className="latest-operations__date" dateTime={operation.date}>
                        {formatOperationDate(operation.date)}
                      </time>
                    </span>
                    <div className="latest-operations__actions">
                      {operation.kind !== 'transfer' && (
                        <button
                          type="button"
                          onClick={() => onEdit(operation)}
                          aria-label={`Редактировать: ${operation.description}`}
                        >
                          Изменить
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDelete(operation)}
                        aria-label={`Удалить: ${operation.description}`}
                      >
                        Удалить
                      </button>
                    </div>
                  </div>
                  <strong
                    className={`latest-operations__amount ${operation.kind === 'transfer' ? 'latest-operations__amount--transfer' : signedAmount >= 0 ? 'latest-operations__amount--income' : 'latest-operations__amount--expense'}`}
                  >
                    {getAmountFormatter(operation.currency).format(signedAmount)}
                  </strong>
                </li>
              );
            })}
          </ul>
          {pageCount > 1 && (
            <nav className="latest-operations__pagination" aria-label="Страницы истории операций">
              <button
                type="button"
                onClick={() => changePage(Math.max(0, page - 1))}
                disabled={page === 0}
              >
                Назад
              </button>
              <span>
                Страница {page + 1} из {pageCount}
              </span>
              <button
                type="button"
                onClick={() => changePage(Math.min(pageCount - 1, page + 1))}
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
};
