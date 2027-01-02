import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/app/auth';
import { useActiveHousehold } from '@/app/household';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { useConfirmDialog } from '@/shared/ui/ConfirmDialog';
import './HouseholdManager.css';

type Member = {
  user_id: string;
  role: 'owner' | 'member';
  can_manage_accounts: boolean;
  can_manage_budgets: boolean;
  can_invite_members: boolean;
  joined_at: string;
  display_name: string | null;
  isCurrentUser: boolean;
};

type Props = { refreshKey?: number };

export const HouseholdManager = ({ refreshKey = 0 }: Props) => {
  const { confirm, confirmDialog } = useConfirmDialog();
  const { user } = useAuth();
  const { activeHouseholdId, households, archivedHouseholds, refreshHouseholds } =
    useActiveHousehold();
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [householdName, setHouseholdName] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [canInvite, setCanInvite] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingName, setSavingName] = useState(false);
  const [savingMemberId, setSavingMemberId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [creatingHousehold, setCreatingHousehold] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [revision, setRevision] = useState(0);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      if (!activeHouseholdId) {
        setHouseholdId(null);
        setMembers([]);
        setIsOwner(false);
        setCanInvite(false);
        setHouseholdName('');
        return;
      }
      const { data: membership, error: membershipError } = await supabase
        .from('household_members')
        .select('role, can_invite_members')
        .eq('household_id', activeHouseholdId)
        .eq('user_id', user.id)
        .single();
      if (membershipError) throw membershipError;

      const id = activeHouseholdId;
      const [householdResult, memberResult] = await Promise.all([
        supabase.from('households').select('id, name').eq('id', id).single(),
        supabase
          .from('household_members')
          .select(
            'user_id, role, can_manage_accounts, can_manage_budgets, can_invite_members, joined_at',
          )
          .eq('household_id', id)
          .order('joined_at', { ascending: true }),
      ]);
      if (householdResult.error) throw householdResult.error;
      if (memberResult.error) throw memberResult.error;

      const memberRows = memberResult.data ?? [];
      const ids = memberRows.map((item) => item.user_id);
      const { data: profiles, error: profilesError } = ids.length
        ? await supabase.from('profiles').select('id, display_name').in('id', ids)
        : { data: [], error: null };
      if (profilesError) throw profilesError;
      const profileById = new Map(
        (profiles ?? []).map((profile) => [profile.id, profile.display_name]),
      );

      setHouseholdId(id);
      setHouseholdName(householdResult.data.name);
      setNameDraft(householdResult.data.name);
      setIsOwner(membership.role === 'owner');
      setCanInvite(membership.role === 'owner' || membership.can_invite_members);
      setMembers(
        memberRows.map((member) => ({
          ...member,
          display_name: profileById.get(member.user_id) ?? null,
          isCurrentUser: member.user_id === user.id,
        })),
      );
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Не удалось загрузить семейный бюджет.'));
    } finally {
      setLoading(false);
    }
  }, [user, activeHouseholdId]);

  useEffect(() => {
    // Async request owns loading and result state; updates follow the network response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey, revision]);

  const createHousehold = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newHouseholdName.trim();
    if (!name) return;
    setCreatingHousehold(true);
    setError(null);
    setNotice(null);
    const { data: createdId, error: createError } = await supabase.rpc('create_household', {
      target_name: name,
    });
    setCreatingHousehold(false);
    if (createError) {
      setError(getErrorMessage(createError));
      return;
    }
    setNewHouseholdName('');
    if (typeof createdId === 'string' && user)
      window.localStorage.setItem('bullget:active-household:' + user.id, createdId);
    refreshHouseholds();
    setNotice('Новый бюджет создан. Он появится в переключателе активного бюджета.');
  };

  const archiveHousehold = async () => {
    if (!householdId || !isOwner || households.length <= 1) return;
    if (
      !(await confirm({
        title: 'Архивировать бюджет?',
        message:
          'Данные бюджета сохранятся, а активным станет другой бюджет. Архивный бюджет можно будет восстановить.',
        confirmLabel: 'В архив',
      }))
    )
      return;
    setError(null);
    setNotice(null);
    const { error: archiveError } = await supabase.rpc('set_household_archived', {
      target_household: householdId,
      archived: true,
    });
    if (archiveError) {
      setError(getErrorMessage(archiveError));
      return;
    }
    window.localStorage.removeItem('bullget:active-household:' + user?.id);
    refreshHouseholds();
    setNotice('Бюджет перемещён в архив.');
  };

  const restoreHousehold = async (household: (typeof archivedHouseholds)[number]) => {
    if (household.role !== 'owner') return;
    setError(null);
    setNotice(null);
    const { error: restoreError } = await supabase.rpc('set_household_archived', {
      target_household: household.id,
      archived: false,
    });
    if (restoreError) {
      setError(getErrorMessage(restoreError));
      return;
    }
    refreshHouseholds();
    setNotice(
      `Бюджет «${household.name}» восстановлен. Его можно выбрать в переключателе активного бюджета.`,
    );
  };

  const createInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!householdId || !canInvite) return;
    setCreatingInvite(true);
    setError(null);
    setNotice(null);
    setInviteLink(null);
    try {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
      const tokenHash = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      const email = inviteEmail.trim().toLowerCase() || null;
      const { error: inviteError } = await supabase.rpc('create_household_invitation', {
        target_household: householdId,
        target_email: email,
        target_token_hash: tokenHash,
        target_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });
      if (inviteError) throw inviteError;
      setInviteLink(window.location.origin + '/invite/' + token);
      setInviteEmail('');
      setNotice('Приглашение создано. Ссылка действует 7 дней и используется один раз.');
    } catch (inviteError) {
      setError(getErrorMessage(inviteError, 'Не удалось создать приглашение.'));
    } finally {
      setCreatingInvite(false);
    }
  };

  const copyInvite = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setNotice('Ссылка скопирована.');
    } catch {
      setError('Не удалось скопировать ссылку. Скопируйте её вручную.');
    }
  };
  const saveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = nameDraft.trim();
    if (!householdId || !normalized) {
      setError('Название бюджета не может быть пустым.');
      return;
    }
    setSavingName(true);
    setError(null);
    setNotice(null);
    const { error: updateError } = await supabase
      .from('households')
      .update({ name: normalized })
      .eq('id', householdId);
    setSavingName(false);
    if (updateError) {
      setError(getErrorMessage(updateError));
      return;
    }
    setHouseholdName(normalized);
    refreshHouseholds();
    setNotice('Название бюджета обновлено.');
  };

  const updatePermission = async (
    member: Member,
    permission: 'can_manage_accounts' | 'can_manage_budgets' | 'can_invite_members',
    value: boolean,
  ) => {
    if (!householdId || !isOwner || member.role === 'owner') return;
    setSavingMemberId(member.user_id);
    setError(null);
    setNotice(null);
    const { error: updateError } = await supabase
      .from('household_members')
      .update({ [permission]: value })
      .eq('household_id', householdId)
      .eq('user_id', member.user_id);
    setSavingMemberId(null);
    if (updateError) {
      setError(getErrorMessage(updateError));
      return;
    }
    setNotice('Права участника обновлены.');
    setRevision((value) => value + 1);
  };

  const removeMember = async (member: Member) => {
    if (!householdId || !isOwner || member.role === 'owner') return;
    const label = member.display_name || 'этого участника';
    if (
      !(await confirm({
        title: 'Удалить участника?',
        message: `Удалить ${label} из бюджета? Его личные данные не удалятся, но доступ к общим данным бюджета будет закрыт.`,
        confirmLabel: 'Удалить',
      }))
    )
      return;
    setSavingMemberId(member.user_id);
    setError(null);
    setNotice(null);
    const { error: deleteError } = await supabase
      .from('household_members')
      .delete()
      .eq('household_id', householdId)
      .eq('user_id', member.user_id);
    setSavingMemberId(null);
    if (deleteError) {
      setError(getErrorMessage(deleteError));
      return;
    }
    setNotice('Участник удалён из бюджета.');
    setRevision((value) => value + 1);
  };

  if (loading)
    return (
      <section className="household-manager">
        <p>Загружаем семейный бюджет...</p>
      </section>
    );

  return (
    <section className="household-manager">
      <header className="household-manager__header">
        <div>
          <h3>Семейный бюджет</h3>
          <p>Участники и доступ к общим финансовым данным.</p>
        </div>
        <span className="household-manager__count">{members.length} участников</span>
      </header>

      {error && (
        <p className="household-manager__error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="household-manager__notice" role="status">
          {notice}
        </p>
      )}
      {archivedHouseholds.length > 0 && (
        <section className="household-manager__archived">
          <div className="household-manager__archived-heading">
            <h4>Архив бюджетов</h4>
            <span>{archivedHouseholds.length}</span>
          </div>
          {archivedHouseholds.map((household) => (
            <div className="household-manager__archived-item" key={household.id}>
              <div>
                <strong>{household.name}</strong>
                <small>
                  {household.role === 'owner' ? 'Вы владелец' : 'Нет прав на восстановление'}
                </small>
              </div>
              {household.role === 'owner' && (
                <button type="button" onClick={() => void restoreHousehold(household)}>
                  Восстановить
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      <form className="household-manager__create-form" onSubmit={createHousehold}>
        <label htmlFor="new-household-name">Создать ещё один бюджет</label>
        <div>
          <input
            id="new-household-name"
            value={newHouseholdName}
            onChange={(event) => setNewHouseholdName(event.target.value)}
            maxLength={80}
            placeholder="Например, Дача"
            required
          />
          <button type="submit" disabled={creatingHousehold}>
            {creatingHousehold ? 'Создаём...' : 'Создать бюджет'}
          </button>
        </div>
      </form>
      {!householdId ? (
        <p className="household-manager__empty">Не удалось найти бюджет текущего пользователя.</p>
      ) : (
        <>
          <form className="household-manager__name-form" onSubmit={saveName}>
            <label htmlFor="household-name">Название бюджета</label>
            <div>
              <input
                id="household-name"
                value={nameDraft}
                onChange={(event) => setNameDraft(event.target.value)}
                maxLength={80}
                disabled={!isOwner}
                required
              />
              {isOwner && (
                <button type="submit" disabled={savingName || nameDraft.trim() === householdName}>
                  {savingName ? 'Сохраняем...' : 'Сохранить'}
                </button>
              )}
            </div>
          </form>

          {isOwner && households.length > 1 && (
            <button
              type="button"
              className="household-manager__archive"
              onClick={() => void archiveHousehold()}
            >
              Архивировать этот бюджет
            </button>
          )}
          {canInvite && (
            <section className="household-invitations">
              <h4>Пригласить участника</h4>
              <p>
                Ссылка действует 7 дней и может быть использована один раз. Если указан email, войти
                нужно именно с него.
              </p>
              <form onSubmit={createInvite}>
                <label htmlFor="household-invite-email">Email (необязательно)</label>
                <input
                  id="household-invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="name@example.com"
                />
                <button type="submit" disabled={creatingInvite}>
                  {creatingInvite ? 'Создаём...' : 'Создать приглашение'}
                </button>
              </form>
              {inviteLink && (
                <div className="household-invitations__link">
                  <input readOnly value={inviteLink} aria-label="Ссылка приглашения" />
                  <button type="button" onClick={() => void copyInvite()}>
                    Копировать ссылку
                  </button>
                </div>
              )}
            </section>
          )}

          <section className="household-members">
            <div className="household-members__heading">
              <h4>Участники</h4>
              <span>Владелец управляет доступом</span>
            </div>
            {members.map((member) => (
              <article className="household-member" key={member.user_id}>
                <div className="household-member__identity">
                  <span className="household-member__avatar" aria-hidden="true">
                    {(member.display_name || member.user_id).slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <strong>
                      {member.display_name || 'Участник Bullget'}
                      {member.isCurrentUser ? ' · вы' : ''}
                    </strong>
                    <small>
                      {member.role === 'owner' ? 'Владелец' : 'Участник'} · с{' '}
                      {new Date(member.joined_at).toLocaleDateString('ru-RU')}
                    </small>
                  </div>
                </div>
                {member.role === 'owner' ? (
                  <span className="household-member__owner">Полный доступ</span>
                ) : isOwner ? (
                  <div
                    className="household-member__permissions"
                    aria-busy={savingMemberId === member.user_id}
                  >
                    <label>
                      <input
                        type="checkbox"
                        checked={member.can_manage_accounts}
                        disabled={savingMemberId === member.user_id}
                        onChange={(event) =>
                          void updatePermission(member, 'can_manage_accounts', event.target.checked)
                        }
                      />{' '}
                      Счета
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={member.can_manage_budgets}
                        disabled={savingMemberId === member.user_id}
                        onChange={(event) =>
                          void updatePermission(member, 'can_manage_budgets', event.target.checked)
                        }
                      />{' '}
                      Бюджеты
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={member.can_invite_members}
                        disabled={savingMemberId === member.user_id}
                        onChange={(event) =>
                          void updatePermission(member, 'can_invite_members', event.target.checked)
                        }
                      />{' '}
                      Приглашения
                    </label>
                    <button
                      type="button"
                      className="is-danger"
                      disabled={savingMemberId === member.user_id}
                      onClick={() => void removeMember(member)}
                    >
                      Удалить
                    </button>
                  </div>
                ) : (
                  <span className="household-member__owner">Участник</span>
                )}
              </article>
            ))}
          </section>
          <p className="household-manager__hint">
            Выбранный бюджет используется во всех разделах кабинета. Личные счета и операции
            остаются закрытыми согласно настройкам приватности.
          </p>
        </>
      )}
      {confirmDialog}
    </section>
  );
};
