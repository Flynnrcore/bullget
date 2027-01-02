import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/app/auth';
import { useActiveHousehold } from '@/app/household';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { useConfirmDialog } from '@/shared/ui/ConfirmDialog';
import './CategoriesManager.css';

type CategoryKind = 'income' | 'expense';
type Category = {
  id: string;
  household_id: string | null;
  name: string;
  kind: CategoryKind;
  color: string | null;
  created_by: string | null;
};
type Props = { refreshKey?: number };

const kindLabels: Record<CategoryKind, string> = { expense: 'Расход', income: 'Доход' };
const defaultColor = '#529275';

export const CategoriesManager = ({ refreshKey = 0 }: Props) => {
  const { confirm, confirmDialog } = useConfirmDialog();
  const { user } = useAuth();
  const { activeHouseholdId } = useActiveHousehold();
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [name, setName] = useState('');
  const [color, setColor] = useState(defaultColor);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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
        setIsOwner(false);
        setCategories([]);
        return;
      }
      const { data: membership, error: membershipError } = await supabase
        .from('household_members')
        .select('role')
        .eq('household_id', activeHouseholdId)
        .eq('user_id', user.id)
        .single();
      if (membershipError) throw membershipError;

      const { data, error: categoriesError } = await supabase
        .from('categories')
        .select('id, household_id, name, kind, color, created_by')
        .or(`household_id.is.null,household_id.eq.${activeHouseholdId}`)
        .order('kind')
        .order('name');
      if (categoriesError) throw categoriesError;

      setHouseholdId(activeHouseholdId);
      setIsOwner(membership.role === 'owner');
      setCategories((data ?? []) as Category[]);
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Не удалось загрузить категории.'));
    } finally {
      setLoading(false);
    }
  }, [user, activeHouseholdId]);

  useEffect(() => {
    // Async request owns loading and result state; updates follow the network response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey, revision]);

  const reset = () => {
    setEditingId(null);
    setName('');
    setKind('expense');
    setColor(defaultColor);
    setError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedName = name.trim();
    if (!user || !householdId || normalizedName.length < 1) {
      setError('Введите название категории.');
      return;
    }
    const duplicate = categories.some(
      (category) =>
        category.kind === kind &&
        category.id !== editingId &&
        category.name.trim().toLocaleLowerCase('ru-RU') ===
          normalizedName.toLocaleLowerCase('ru-RU'),
    );
    if (duplicate) {
      setError('Категория с таким названием уже существует.');
      return;
    }
    if (editingId && !isOwner) {
      setError('Изменять пользовательские категории может только владелец бюджета.');
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (editingId) {
        const currentCategory = categories.find((category) => category.id === editingId);
        if (currentCategory && currentCategory.kind !== kind) {
          const [transactions, budgets, recurring] = await Promise.all([
            supabase
              .from('transactions')
              .select('id', { count: 'exact', head: true })
              .eq('category_id', editingId),
            supabase
              .from('budgets')
              .select('id', { count: 'exact', head: true })
              .eq('category_id', editingId),
            supabase
              .from('recurring_transactions')
              .select('id', { count: 'exact', head: true })
              .eq('category_id', editingId),
          ]);
          const lookupError = transactions.error || budgets.error || recurring.error;
          if (lookupError) throw lookupError;
          const usedCount =
            (transactions.count ?? 0) + (budgets.count ?? 0) + (recurring.count ?? 0);
          if (usedCount > 0) {
            throw new Error(
              'Нельзя изменить тип категории, пока она используется в операциях, бюджетах или регулярных платежах.',
            );
          }
        }
      }
      const result = editingId
        ? await supabase
            .from('categories')
            .update({ name: normalizedName, kind, color })
            .eq('id', editingId)
            .eq('household_id', householdId)
        : await supabase.from('categories').insert({
            household_id: householdId,
            created_by: user.id,
            name: normalizedName,
            kind,
            color,
          });
      if (result.error) throw result.error;
      reset();
      setNotice(editingId ? 'Категория обновлена.' : 'Категория создана.');
      setRevision((value) => value + 1);
    } catch (saveError) {
      setError(getErrorMessage(saveError, 'Не удалось сохранить категорию.'));
    } finally {
      setSaving(false);
    }
  };

  const edit = (category: Category) => {
    if (!isOwner || !category.household_id) return;
    setEditingId(category.id);
    setName(category.name);
    setKind(category.kind);
    setColor(category.color || defaultColor);
    setError(null);
    setNotice(null);
  };

  const remove = async (category: Category) => {
    if (!isOwner || !category.household_id) return;
    if (
      !(await confirm({
        title: 'Удалить категорию?',
        message: `Категория «${category.name}» будет удалена. Исторические операции не будут удалены.`,
        confirmLabel: 'Удалить',
      }))
    )
      return;
    setError(null);
    setNotice(null);
    try {
      const [transactions, budgets, recurring] = await Promise.all([
        supabase
          .from('transactions')
          .select('id', { count: 'exact', head: true })
          .eq('category_id', category.id),
        supabase
          .from('budgets')
          .select('id', { count: 'exact', head: true })
          .eq('category_id', category.id),
        supabase
          .from('recurring_transactions')
          .select('id', { count: 'exact', head: true })
          .eq('category_id', category.id),
      ]);
      const lookupError = transactions.error || budgets.error || recurring.error;
      if (lookupError) throw lookupError;
      const usedCount = (transactions.count ?? 0) + (budgets.count ?? 0) + (recurring.count ?? 0);
      if (usedCount > 0) {
        throw new Error(
          `Категория используется: операций — ${transactions.count ?? 0}, бюджетов — ${budgets.count ?? 0}, регулярных операций — ${recurring.count ?? 0}. Сначала замените категорию в этих записях.`,
        );
      }
      const { error: deleteError } = await supabase
        .from('categories')
        .delete()
        .eq('id', category.id)
        .eq('household_id', householdId);
      if (deleteError) throw deleteError;
      if (editingId === category.id) reset();
      setNotice('Категория удалена.');
      setRevision((value) => value + 1);
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Не удалось удалить категорию.'));
    }
  };

  const visibleKinds: CategoryKind[] = ['expense', 'income'];

  return (
    <section className="categories-manager">
      <div className="categories-manager__intro">
        <h3>Категории доходов и расходов</h3>
        <p>
          Общие категории доступны всем участникам. Пользовательские категории относятся к вашему
          бюджету.
        </p>
      </div>

      <form className="categories-form" onSubmit={submit}>
        <h4>{editingId ? 'Изменить категорию' : 'Новая категория'}</h4>
        <div className="categories-form__fields">
          <label>
            Название
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Например, Такси или Фриланс"
              maxLength={60}
              required
            />
          </label>
          <label>
            Тип
            <select value={kind} onChange={(event) => setKind(event.target.value as CategoryKind)}>
              <option value="expense">Расход</option>
              <option value="income">Доход</option>
            </select>
          </label>
          <label className="categories-form__color">
            Цвет
            <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
          </label>
        </div>
        {error && (
          <p className="categories-manager__error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="categories-manager__notice" role="status">
            {notice}
          </p>
        )}
        <div className="categories-form__actions">
          <button type="submit" disabled={saving || !householdId}>
            {saving ? 'Сохраняем...' : editingId ? 'Сохранить' : 'Добавить категорию'}
          </button>
          {editingId && (
            <button type="button" className="is-secondary" onClick={reset}>
              Отмена
            </button>
          )}
        </div>
        {!householdId && !loading && (
          <p className="categories-manager__hint">
            Не удалось найти бюджет для текущего пользователя.
          </p>
        )}
        {!isOwner && householdId && (
          <p className="categories-manager__hint">
            Создавать категории можно всем участникам. Редактирование и удаление доступны владельцу
            бюджета.
          </p>
        )}
      </form>

      {loading ? (
        <p>Загружаем категории...</p>
      ) : (
        <div className="categories-manager__groups">
          {visibleKinds.map((categoryKind) => {
            const list = categories.filter((category) => category.kind === categoryKind);
            return (
              <section className="categories-group" key={categoryKind}>
                <div className="categories-group__heading">
                  <h4>{kindLabels[categoryKind]}</h4>
                  <span>{list.length}</span>
                </div>
                {list.length === 0 ? (
                  <p className="categories-manager__empty">Категорий пока нет.</p>
                ) : (
                  <ul className="categories-list">
                    {list.map((category) => {
                      const isCustom = category.household_id === householdId;
                      return (
                        <li className="categories-list__item" key={category.id}>
                          <span
                            className="categories-list__swatch"
                            style={{ backgroundColor: category.color || defaultColor }}
                          />
                          <span className="categories-list__name">{category.name}</span>
                          <span className="categories-list__scope">
                            {isCustom ? 'Моя категория' : 'Общая'}
                          </span>
                          {isCustom && isOwner && (
                            <div className="categories-list__actions">
                              <button type="button" onClick={() => edit(category)}>
                                Изменить
                              </button>
                              <button
                                type="button"
                                className="is-danger"
                                onClick={() => void remove(category)}
                              >
                                Удалить
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
      {confirmDialog}
    </section>
  );
};
