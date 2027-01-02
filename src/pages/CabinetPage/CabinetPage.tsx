import { useState } from 'react';
import {
  ChartNoAxesCombined,
  History,
  House,
  LayoutDashboard,
  Repeat,
  Target,
  Wallet,
} from 'lucide-react';
import { useActiveHousehold } from '@/app/household';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { useConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { DateRangePicker, type DateRange } from '@/shared/ui/DateRangePicker';
import { Widget } from '@/shared/ui/Widget';
import { AppHeader } from '@/shared/ui/AppHeader';
import { FinanceSummary } from '@/features/CabinetOverview/ui/FinanceSummary';
import {
  useCabinetData,
  type Account,
  type CabinetOperation,
} from '@/features/CabinetOverview/model/useCabinetData';
import { escapeCsvCell } from '@/shared/lib/escapeCsvCell.mjs';
import { useOperationsPage } from '@/features/CabinetOverview/model/useOperationsPage';
import { useActivityLogPage } from '@/features/CabinetOverview/model/useActivityLogPage';
import { ActivityLog } from '@/features/CabinetOverview/ui/ActivityLog';
import { EditOperationModal } from '@/features/CabinetOverview/ui/EditOperationModal';
import { EditAccountModal } from '@/features/CabinetOverview/ui/EditAccountModal';
import { FinanceEntryForm } from '@/features/CabinetOverview/ui/FinanceEntryForm';
import { BudgetManager } from '@/features/CabinetOverview/ui/BudgetManager';
import { SavingsGoals } from '@/features/CabinetOverview/ui/SavingsGoals';
import { RecurringTransactions } from '@/features/CabinetOverview/ui/RecurringTransactions';
import { HouseholdManager } from '@/features/CabinetOverview/ui/HouseholdManager';
import { ExpensesByCategory } from '@/widgets/ExpensesByCategory';
import { LatestOperations } from '@/widgets/LatestOperations';
import { IncomeAndExpenses } from '@/widgets/ IncomeAndExpenses';
import './CabinetPage.css';

const today = new Date();
const initialPeriod: DateRange = [
  new Date(today.getFullYear(), today.getMonth(), 1),
  new Date(today.getFullYear(), today.getMonth() + 1, 0),
];

const formatAmount = (amount: number, currency: string) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);

const getPeriodComparison = (current: number, previous: number) => {
  if (previous === 0) return current === 0 ? undefined : 'Ранее не было';
  const change = Math.round(((current - previous) / previous) * 100);
  return `${change > 0 ? '+' : ''}${change}% к прошлому периоду`;
};

const sections = [
  { path: 'overview', label: 'Обзор', mobileLabel: 'Обзор', icon: LayoutDashboard },
  { path: 'finance', label: 'Счета и операции', mobileLabel: 'Счета', icon: Wallet },
  { path: 'budgets', label: 'Планирование', mobileLabel: 'План', icon: ChartNoAxesCombined },
  { path: 'goals', label: 'Цели накоплений', mobileLabel: 'Цели', icon: Target },
  { path: 'recurring', label: 'Регулярные платежи', mobileLabel: 'Платежи', icon: Repeat },
  { path: 'household', label: 'Семья и доступ', mobileLabel: 'Семья', icon: House },
  { path: 'history', label: 'История', mobileLabel: 'История', icon: History },
] as const;

export const CabinetPage = () => {
  const { confirm, confirmDialog } = useConfirmDialog();
  const { section = 'overview' } = useParams<{ section?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const financeTab = searchParams.get('tab') === 'operations' ? 'operations' : 'accounts';
  const {
    households,
    activeHouseholdId,
    setActiveHouseholdId,
    loading: householdsLoading,
  } = useActiveHousehold();
  const [period, setPeriod] = useState<DateRange>(initialPeriod);
  const [historyTab, setHistoryTab] = useState<'operations' | 'activity'>('operations');
  const [operationSearch, setOperationSearch] = useState('');
  const data = useCabinetData(period, activeHouseholdId, section === 'overview');
  const isOperationsView =
    section === 'history' || (section === 'finance' && financeTab === 'operations');
  const history = useOperationsPage(
    period,
    activeHouseholdId,
    data.accounts,
    isOperationsView && (section !== 'history' || historyTab === 'operations'),
    operationSearch,
  );
  const activity = useActivityLogPage(
    period,
    activeHouseholdId,
    section === 'history' && historyTab === 'activity',
  );
  const [editingOperation, setEditingOperation] = useState<CabinetOperation | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [exportingOperations, setExportingOperations] = useState(false);

  if (section === 'accounts') return <Navigate to="/cabinet/finance?tab=accounts" replace />;
  if (section === 'operations') return <Navigate to="/cabinet/finance?tab=operations" replace />;
  if (section === 'categories') return <Navigate to="/cabinet/budgets" replace />;
  if (!sections.some((item) => item.path === section))
    return <Navigate to="/cabinet/overview" replace />;

  const handleDeleteOperation = async (operation: CabinetOperation) => {
    if (
      !(await confirm({
        title: 'Удалить операцию?',
        message:
          'Баланс счёта будет пересчитан автоматически. Удалённую операцию нельзя будет восстановить.',
        confirmLabel: 'Удалить',
      }))
    )
      return;
    setOperationError(null);
    const { error } = await supabase.from('transactions').delete().eq('id', operation.id);
    if (error) {
      setOperationError(getErrorMessage(error));
      return;
    }
    data.refresh();
    history.refresh();
  };

  const exportOperations = async () => {
    setExportingOperations(true);
    setOperationError(null);
    try {
      const rows = await history.exportAll();
      if (rows.length === 0) {
        setOperationError('Нет операций для экспорта за выбранный период.');
        return;
      }
      const columns = [
        'Дата',
        'Тип',
        'Счёт',
        'Счёт перевода',
        'Категория',
        'Описание',
        'Сумма',
        'Валюта',
      ];
      const lines = rows.map((row) =>
        [
          new Date(row.date).toLocaleString('ru-RU'),
          row.kind === 'income' ? 'Доход' : row.kind === 'expense' ? 'Расход' : 'Перевод',
          row.accountName,
          row.transferToAccountName,
          row.categoryName,
          row.description,
          row.amount.toFixed(2),
          row.currency,
        ]
          .map(escapeCsvCell)
          .join(';'),
      );
      const csv = '\uFEFF' + [columns.map(escapeCsvCell).join(';'), ...lines].join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `bullget-operations-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setOperationError(getErrorMessage(exportError, 'Не удалось экспортировать операции.'));
    } finally {
      setExportingOperations(false);
    }
  };

  const currencies = [...new Set(data.accounts.map((account) => account.currency))];

  return (
    <main className="cabinet-page">
      <AppHeader compact />
      <div className="cabinet-layout">
        <aside className="cabinet-sidebar" aria-label="Разделы личного кабинета">
          <div className="cabinet-sidebar__heading">Личный кабинет</div>
          <nav className="cabinet-nav">
            {sections.map((item) => (
              <Link
                key={item.path}
                to={`/cabinet/${item.path}`}
                className={
                  section === item.path ? 'cabinet-nav__link is-active' : 'cabinet-nav__link'
                }
                aria-current={section === item.path ? 'page' : undefined}
                title={item.label}
              >
                <item.icon
                  className="cabinet-nav__icon"
                  size={19}
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span className="cabinet-nav__label">{item.label}</span>
                <span className="cabinet-nav__mobile-label">{item.mobileLabel}</span>
              </Link>
            ))}
          </nav>
        </aside>

        <div className="cabinet-content">
          {households.length > 1 && (
            <div className="cabinet-household-switcher">
              <label htmlFor="active-household">Активный бюджет</label>
              <select
                id="active-household"
                value={activeHouseholdId ?? ''}
                disabled={householdsLoading}
                onChange={(event) => setActiveHouseholdId(event.target.value)}
              >
                {households.map((household) => (
                  <option key={household.id} value={household.id}>
                    {household.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {data.error && (
            <p className="cabinet-page__error" role="alert">
              Не удалось загрузить данные: {data.error}
            </p>
          )}

          {section === 'overview' && (
            <>
              <section className="cabinet-section-heading">
                <div>
                  <h2>Обзор финансов</h2>
                  <p>Главное о ваших деньгах за выбранный период</p>
                </div>
                <DateRangePicker
                  value={period}
                  onChange={setPeriod}
                  css={{ width: 'min(100%, 420px)' }}
                />
              </section>
              {data.currencySummaries.map((summary) => (
                <section
                  className="cabinet-currency-overview"
                  key={summary.currency}
                  aria-label={`Финансы в ${summary.currency}`}
                >
                  <h3>{summary.currency}</h3>
                  <section
                    className="total-balance-card"
                    aria-label={`Общий баланс в ${summary.currency}`}
                  >
                    <div className="total-balance-card__content">
                      <span className="total-balance-card__label">Общий баланс</span>
                      <strong className="total-balance-card__amount">
                        {data.loading ? '—' : formatAmount(summary.balance, summary.currency)}
                      </strong>
                      <span className="total-balance-card__hint">По всем активным счетам</span>
                    </div>
                    <video
                      className="total-balance-card__animation"
                      autoPlay
                      loop
                      muted
                      playsInline
                      preload="metadata"
                      aria-hidden="true"
                      disablePictureInPicture
                    >
                      <source src="/total_animation.webm" type="video/webm" />
                      <source src="/total_animation.mov.mp4" type="video/mp4" />
                    </video>
                  </section>
                  <section className="mini-widgets" aria-busy={data.loading}>
                    <Widget>
                      <FinanceSummary
                        kind="income"
                        title="Доходы за период"
                        amount={data.loading ? '—' : formatAmount(summary.income, summary.currency)}
                        trend={
                          data.loading
                            ? undefined
                            : getPeriodComparison(summary.income, summary.previousIncome)
                        }
                      />
                    </Widget>
                    <Widget>
                      <FinanceSummary
                        kind="expense"
                        title="Расходы за период"
                        amount={
                          data.loading ? '—' : formatAmount(summary.expenses, summary.currency)
                        }
                        trend={
                          data.loading
                            ? undefined
                            : getPeriodComparison(summary.expenses, summary.previousExpenses)
                        }
                      />
                    </Widget>
                    <Widget>
                      <FinanceSummary
                        kind="forecast"
                        title="Прогноз расходов"
                        amount={
                          data.loading || summary.projectedExpenses === null
                            ? '—'
                            : formatAmount(summary.projectedExpenses, summary.currency)
                        }
                        trend={
                          summary.projectedExpenses === null
                            ? 'Доступен для текущего периода'
                            : 'При текущем темпе трат'
                        }
                      />
                    </Widget>

                  </section>
                </section>
              ))}
              {data.chartCurrencies.length <= 1 ? (
                <div className="main-widgets" aria-busy={data.loading}>
                  <Widget>
                    <IncomeAndExpenses data={data.chart} />
                  </Widget>
                  <Widget>
                    <ExpensesByCategory categories={data.expensesByCategory} />
                  </Widget>
                </div>
              ) : (
                <p className="cabinet-page__hint">
                  Графики по категориям и динамике доступны, когда операции за выбранный период
                  используют одну валюту. Суммы в разных валютах не объединяются.
                </p>
              )}
              <section className="cabinet-panel">
                <LatestOperations
                  operations={data.operations.slice(0, 15)}
                  onEdit={setEditingOperation}
                  onDelete={handleDeleteOperation}
                />
                <Link className="cabinet-panel__more" to="/cabinet/history">
                  Все операции →
                </Link>
              </section>
            </>
          )}

          {section === 'finance' && (
            <>
              <section className="cabinet-section-heading">
                <div>
                  <h2>Счета и операции</h2>
                  <p>Управляйте деньгами и просматривайте их движение в одном месте</p>
                </div>
              </section>
              <div className="cabinet-subnav" role="tablist" aria-label="Счета и операции">
                <button
                  type="button"
                  role="tab"
                  aria-selected={financeTab === 'accounts'}
                  className={financeTab === 'accounts' ? 'is-active' : ''}
                  onClick={() => setSearchParams({ tab: 'accounts' })}
                >
                  Счета
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={financeTab === 'operations'}
                  className={financeTab === 'operations' ? 'is-active' : ''}
                  onClick={() => setSearchParams({ tab: 'operations' })}
                >
                  Операции
                </button>
              </div>
              {financeTab === 'accounts' ? (
                <>
                  <section className="accounts-overview">
                    <div className="accounts-overview__heading">
                      <h3>Активные счета</h3>
                      <span>{data.activeAccounts.length}</span>
                    </div>
                    {data.loading ? (
                      <p>Загружаем счета...</p>
                    ) : data.activeAccounts.length === 0 ? (
                      <p>Счетов пока нет. Создайте первый счёт ниже.</p>
                    ) : (
                      <ul className="accounts-overview__list">
                        {data.activeAccounts.map((account) => (
                          <li className="accounts-overview__item" key={account.id}>
                            <div className="accounts-overview__details">
                              <span className="accounts-overview__name">{account.name}</span>
                              <strong>
                                {new Intl.NumberFormat('ru-RU', {
                                  style: 'currency',
                                  currency: account.currency,
                                  maximumFractionDigits: 2,
                                }).format(Number(account.balance))}
                              </strong>
                              <span className="accounts-overview__visibility">
                                {account.visibility === 'private' ? 'Личный' : 'Общий'}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="accounts-overview__edit"
                              onClick={() => setEditingAccount(account)}
                            >
                              Настроить
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                  {data.accounts.some((account) => account.is_archived) && (
                    <details className="accounts-overview accounts-overview--archived">
                      <summary className="accounts-overview__archive-summary">
                        <span>Архив счетов</span>
                        <span className="accounts-overview__archive-meta">
                          {data.accounts.filter((account) => account.is_archived).length}
                          <span className="accounts-overview__archive-chevron" aria-hidden="true">
                            ⌄
                          </span>
                        </span>
                      </summary>
                      <ul className="accounts-overview__list">
                        {data.accounts
                          .filter((account) => account.is_archived)
                          .map((account) => (
                            <li className="accounts-overview__item" key={account.id}>
                              <div className="accounts-overview__details">
                                <span className="accounts-overview__name">{account.name}</span>
                                <strong>
                                  {new Intl.NumberFormat('ru-RU', {
                                    style: 'currency',
                                    currency: account.currency,
                                    maximumFractionDigits: 2,
                                  }).format(Number(account.balance))}
                                </strong>
                                <span className="accounts-overview__visibility">Архивный</span>
                              </div>
                              <button
                                type="button"
                                className="accounts-overview__edit"
                                onClick={() => setEditingAccount(account)}
                              >
                                Настройки / восстановить
                              </button>
                            </li>
                          ))}
                      </ul>
                    </details>
                  )}
                  <FinanceEntryForm
                    accounts={data.activeAccounts}
                    onSaved={data.refresh}
                    initialMode="account"
                    showModeTabs={false}
                  />
                </>
              ) : (
                <>
                  <section className="cabinet-panel">
                    <div className="cabinet-history-toolbar">
                      <label className="cabinet-history-search">
                        <span>Поиск по описанию операции</span>
                        <input
                          type="search"
                          value={operationSearch}
                          onChange={(event) => setOperationSearch(event.target.value)}
                          placeholder="Например, продукты или аренда"
                        />
                      </label>
                      <button
                        type="button"
                        className="cabinet-export-button"
                        onClick={() => void exportOperations()}
                        disabled={exportingOperations || history.loading}
                      >
                        {exportingOperations ? 'Готовим файл...' : 'Экспорт CSV'}
                      </button>
                    </div>
                    <DateRangePicker
                      value={period}
                      onChange={setPeriod}
                      css={{ width: '100%', maxWidth: '420px' }}
                    />
                    <FinanceEntryForm
                      accounts={data.activeAccounts}
                      onSaved={data.refresh}
                      initialMode="transaction"
                      showModeTabs={false}
                    />
                  </section>
                  <section className="cabinet-panel" aria-busy={data.loading || history.loading}>
                    {history.error && (
                      <p className="cabinet-page__error" role="alert">
                        Не удалось загрузить операции: {history.error}
                      </p>
                    )}
                    {data.loading || history.loading ? (
                      <p>Загружаем операции...</p>
                    ) : (
                      <LatestOperations
                        operations={history.operations}
                        onEdit={setEditingOperation}
                        onDelete={handleDeleteOperation}
                        title={`Все операции · ${history.totalCount}`}
                        pagination={{
                          page: history.page,
                          pageCount: history.pageCount,
                          onPageChange: history.setPage,
                        }}
                      />
                    )}
                  </section>
                </>
              )}
            </>
          )}

          {section === 'history' && (
            <>
              <section className="cabinet-section-heading">
                <div>
                  <h2>История операций</h2>
                  <p>Все доходы, расходы и переводы выбранного бюджета</p>
                </div>
                <DateRangePicker value={period} onChange={setPeriod} css={{ width: '50%' }} />
              </section>
              <div className="cabinet-subnav" role="tablist" aria-label="История бюджета">
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyTab === 'operations'}
                  className={historyTab === 'operations' ? 'is-active' : ''}
                  onClick={() => setHistoryTab('operations')}
                >
                  Операции
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyTab === 'activity'}
                  className={historyTab === 'activity' ? 'is-active' : ''}
                  onClick={() => setHistoryTab('activity')}
                >
                  Журнал изменений
                </button>
              </div>
              {historyTab === 'operations' ? (
                <>
                  <div className="cabinet-history-toolbar">
                    <label className="cabinet-history-search">
                      <span>Поиск по описанию операции</span>
                      <input
                        type="search"
                        value={operationSearch}
                        onChange={(event) => setOperationSearch(event.target.value)}
                        placeholder="Например, продукты или аренда"
                      />
                    </label>
                    <button
                      type="button"
                      className="cabinet-export-button"
                      onClick={() => void exportOperations()}
                      disabled={exportingOperations || history.loading}
                    >
                      {exportingOperations ? 'Готовим файл...' : 'Экспорт CSV'}
                    </button>
                  </div>
                  <section className="cabinet-panel" aria-busy={history.loading}>
                    {history.error && (
                      <p className="cabinet-page__error" role="alert">
                        Не удалось загрузить историю: {history.error}
                      </p>
                    )}
                    {history.loading ? (
                      <p>Загружаем операции...</p>
                    ) : (
                      <LatestOperations
                        operations={history.operations}
                        onEdit={setEditingOperation}
                        onDelete={handleDeleteOperation}
                        title={`Все операции · ${history.totalCount}`}
                        pagination={{
                          page: history.page,
                          pageCount: history.pageCount,
                          onPageChange: history.setPage,
                        }}
                      />
                    )}
                  </section>
                </>
              ) : (
                <section className="cabinet-panel" aria-busy={activity.loading}>
                  {activity.error && (
                    <p className="cabinet-page__error" role="alert">
                      Не удалось загрузить журнал: {activity.error}
                    </p>
                  )}
                  {activity.loading ? (
                    <p>Загружаем журнал изменений...</p>
                  ) : (
                    <ActivityLog
                      entries={activity.entries}
                      totalCount={activity.totalCount}
                      page={activity.page}
                      pageCount={activity.pageCount}
                      onPageChange={activity.setPage}
                    />
                  )}
                </section>
              )}
            </>
          )}

          {section === 'household' && (
            <>
              <section className="cabinet-section-heading">
                <div>
                  <h2>Семья и доступ</h2>
                  <p>Общие бюджеты, участники и права доступа</p>
                </div>
              </section>
              <HouseholdManager refreshKey={data.revision} />
            </>
          )}

          {section === 'budgets' && (
            <>
              <section className="cabinet-section-heading">
                <div>
                  <h2>Планирование</h2>
                  <p>План расходов на месяц, фактические траты и остатки по категориям</p>
                </div>
              </section>
              <BudgetManager refreshKey={data.revision} currencies={currencies} />
            </>
          )}

          {section === 'recurring' && (
            <>
              <section className="cabinet-section-heading">
                <div>
                  <h2>Регулярные операции</h2>
                  <p>Платежи и поступления по расписанию</p>
                </div>
              </section>
              <RecurringTransactions refreshKey={data.revision} onProcessed={data.refresh} />
            </>
          )}

          {section === 'goals' && (
            <>
              <section className="cabinet-section-heading">
                <div>
                  <h2>Цели накоплений</h2>
                  <p>Отслеживайте прогресс и приближайтесь к финансовым целям</p>
                </div>
              </section>
              <SavingsGoals refreshKey={data.revision} currencies={currencies} />
            </>
          )}

          {operationError && (
            <p className="cabinet-page__error" role="alert">
              Не удалось удалить операцию: {operationError}
            </p>
          )}
        </div>
      </div>
      {editingOperation && (
        <EditOperationModal
          operation={editingOperation}
          accounts={data.activeAccounts}
          onClose={() => setEditingOperation(null)}
          onSaved={() => {
            data.refresh();
            history.refresh();
          }}
        />
      )}
      {editingAccount && (
        <EditAccountModal
          account={editingAccount}
          onClose={() => setEditingAccount(null)}
          onSaved={() => {
            data.refresh();
            setEditingAccount(null);
          }}
        />
      )}
      {confirmDialog}
    </main>
  );
};
