import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Page } from '@/components/Page';
import { supabase } from '@/lib/supabase';
import { getMobileErrorMessage } from '@/lib/getErrorMessage';
import { useActiveHousehold } from '@/providers/ActiveHouseholdProvider';
import { useAuth } from '@/providers/AuthProvider';
import { colors, spacing } from '@/theme';

type Member = {
  user_id: string;
  role: 'owner' | 'member';
  can_manage_accounts: boolean;
  can_manage_budgets: boolean;
  can_invite_members: boolean;
  joined_at: string;
  display_name: string | null;
};
type HouseholdRecord = { id: string; name: string; is_archived: boolean; role: 'owner' | 'member' };
type Permission = 'can_manage_accounts' | 'can_manage_budgets' | 'can_invite_members';

export default function HouseholdScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { households, activeHouseholdId, setActiveHouseholdId, refreshHouseholds } =
    useActiveHousehold();
  const [householdId, setHouseholdId] = useState<string | null>(activeHouseholdId);
  const [householdName, setHouseholdName] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [archived, setArchived] = useState<HouseholdRecord[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [canInvite, setCanInvite] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingMemberId, setSavingMemberId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const loadData = useCallback(async () => {
    if (!user) {
      setMembers([]);
      setArchived([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data: memberships, error: membershipError } = await supabase
      .from('household_members')
      .select('household_id, role')
      .eq('user_id', user.id)
      .order('joined_at', { ascending: true });
    if (membershipError) throw membershipError;
    const ids = (memberships ?? []).map((item) => item.household_id);
    const [householdResult, memberResult] = await Promise.all([
      ids.length
        ? supabase.from('households').select('id, name, is_archived').in('id', ids)
        : Promise.resolve({ data: [], error: null }),
      householdId
        ? supabase
            .from('household_members')
            .select(
              'user_id, role, can_manage_accounts, can_manage_budgets, can_invite_members, joined_at',
            )
            .eq('household_id', householdId)
            .order('joined_at', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (householdResult.error) throw householdResult.error;
    if (memberResult.error) throw memberResult.error;

    const roleById = new Map(
      (memberships ?? []).map((item) => [item.household_id, item.role as HouseholdRecord['role']]),
    );
    const householdRows = householdResult.data ?? [];
    setArchived(
      householdRows
        .filter((item) => item.is_archived)
        .map((item) => ({ ...item, role: roleById.get(item.id) ?? 'member' })),
    );
    const selected = householdRows.find((item) => item.id === householdId && !item.is_archived);
    if (!selected) {
      setMembers([]);
      setHouseholdName('');
      setIsOwner(false);
      setCanInvite(false);
      setLoading(false);
      return;
    }
    const selectedRole = roleById.get(selected.id) ?? 'member';
    setHouseholdName(selected.name);
    setNameDraft(selected.name);
    setIsOwner(selectedRole === 'owner');
    const currentMembership = (memberships ?? []).find((item) => item.household_id === selected.id);
    const canInviteResult = currentMembership
      ? await supabase
          .from('household_members')
          .select('can_invite_members')
          .eq('household_id', selected.id)
          .eq('user_id', user.id)
          .single()
      : { data: null, error: null };
    if (canInviteResult.error) throw canInviteResult.error;
    setCanInvite(selectedRole === 'owner' || canInviteResult.data?.can_invite_members === true);

    const memberRows = memberResult.data ?? [];
    const memberIds = memberRows.map((item) => item.user_id);
    const profilesResult = memberIds.length
      ? await supabase.from('profiles').select('id, display_name').in('id', memberIds)
      : { data: [], error: null };
    if (profilesResult.error) throw profilesResult.error;
    const profileNames = new Map(
      (profilesResult.data ?? []).map((item) => [item.id, item.display_name]),
    );
    setMembers(
      memberRows.map((member) => ({
        ...member,
        role: member.role as Member['role'],
        display_name: profileNames.get(member.user_id) ?? null,
      })),
    );
    setLoading(false);
  }, [user, householdId]);

  useEffect(() => {
    let active = true;
    // The async loader owns loading and result state; updates follow Supabase responses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData().catch((caught: unknown) => {
      if (active) {
        setError(getMobileErrorMessage(caught));
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [loadData, revision]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await loadData();
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setRefreshing(false);
    }
  };

  const createHousehold = async () => {
    const name = newHouseholdName.trim();
    if (!name) {
      setError('Введите название нового бюджета.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { data, error: createError } = await supabase.rpc('create_household', {
        target_name: name,
      });
      if (createError) throw createError;
      if (typeof data === 'string') {
        await setActiveHouseholdId(data);
        setHouseholdId(data);
      }
      setNewHouseholdName('');
      refreshHouseholds();
      setNotice('Бюджет создан.');
      setRevision((value) => value + 1);
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const archiveHousehold = () => {
    if (!householdId || !isOwner || households.length <= 1) return;
    Alert.alert(
      'Архивировать бюджет?',
      'Данные сохранятся. Архивный бюджет можно будет восстановить.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'В архив',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const { error: archiveError } = await supabase.rpc('set_household_archived', {
                target_household: householdId,
                archived: true,
              });
              if (archiveError) {
                setError(getMobileErrorMessage(archiveError));
                return;
              }
              const nextHousehold = households.find((item) => item.id !== householdId);
              if (nextHousehold) {
                setHouseholdId(nextHousehold.id);
                await setActiveHouseholdId(nextHousehold.id);
              }
              refreshHouseholds();
              setNotice('Бюджет перемещён в архив.');
            })();
          },
        },
      ],
    );
  };

  const restoreHousehold = async (item: HouseholdRecord) => {
    setSaving(true);
    setError(null);
    try {
      const { error: restoreError } = await supabase.rpc('set_household_archived', {
        target_household: item.id,
        archived: false,
      });
      if (restoreError) throw restoreError;
      refreshHouseholds();
      setNotice(`Бюджет «${item.name}» восстановлен.`);
      setRevision((value) => value + 1);
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const saveName = async () => {
    const normalized = nameDraft.trim();
    if (!householdId || !normalized) {
      setError('Название бюджета не может быть пустым.');
      return;
    }
    setSaving(true);
    setError(null);
    const { error: updateError } = await supabase
      .from('households')
      .update({ name: normalized })
      .eq('id', householdId);
    setSaving(false);
    if (updateError) {
      setError(getMobileErrorMessage(updateError));
      return;
    }
    setHouseholdName(normalized);
    refreshHouseholds();
    setNotice('Название бюджета обновлено.');
  };

  const createInvite = async () => {
    if (!householdId || !canInvite) return;
    setSaving(true);
    setError(null);
    setInviteLink('');
    try {
      const { data, error: inviteError } = await supabase.rpc('create_household_invitation_token', {
        target_household: householdId,
        target_email: inviteEmail.trim().toLowerCase() || null,
        target_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      });
      if (inviteError) throw inviteError;
      if (typeof data !== 'string') throw new Error('Не удалось получить ссылку приглашения.');
      const link = `bullget://invite/${data}`;
      setInviteLink(link);
      setInviteEmail('');
      setNotice('Приглашение создано. Ссылка действует 7 дней и используется один раз.');
    } catch (caught) {
      setError(getMobileErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const shareInvite = async () => {
    if (!inviteLink) return;
    try {
      await Share.share({ message: inviteLink });
    } catch {
      setError('Не удалось открыть меню отправки приглашения.');
    }
  };

  const updatePermission = async (member: Member, permission: Permission, value: boolean) => {
    if (!householdId || !isOwner || member.role === 'owner') return;
    setSavingMemberId(member.user_id);
    setError(null);
    const { error: updateError } = await supabase
      .from('household_members')
      .update({ [permission]: value })
      .eq('household_id', householdId)
      .eq('user_id', member.user_id);
    setSavingMemberId(null);
    if (updateError) {
      setError(getMobileErrorMessage(updateError));
      return;
    }
    setNotice('Права участника обновлены.');
    setRevision((value) => value + 1);
  };

  const removeMember = (member: Member) => {
    if (!householdId || !isOwner || member.role === 'owner') return;
    Alert.alert(
      'Удалить участника?',
      `Удалить ${member.display_name || 'участника'} из бюджета? Личные данные не будут удалены.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const { error: deleteError } = await supabase
                .from('household_members')
                .delete()
                .eq('household_id', householdId)
                .eq('user_id', member.user_id);
              if (deleteError) {
                setError(getMobileErrorMessage(deleteError));
                return;
              }
              setNotice('Участник удалён из бюджета.');
              setRevision((value) => value + 1);
            })();
          },
        },
      ],
    );
  };

  const activeOptions = households;

  return (
    <Page>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backText}>‹ Назад</Text>
        </Pressable>
        <Text style={styles.eyebrow}>СОВМЕСТНЫЙ ДОСТУП</Text>
        <Text style={styles.title}>Семья и доступ</Text>
        <Text style={styles.subtitle}>Управляйте бюджетами, участниками и разрешениями.</Text>
      </View>
      <ScrollView
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
        contentContainerStyle={styles.content}
      >
        {error ? <Message text={error} danger onDismiss={() => setError(null)} /> : null}
        {notice ? <Message text={notice} onDismiss={() => setNotice(null)} /> : null}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Мои бюджеты</Text>
          <View style={styles.choices}>
            {activeOptions.map((item) => (
              <Choice
                key={item.id}
                active={householdId === item.id}
                label={item.name}
                onPress={() => {
                  setHouseholdId(item.id);
                  void setActiveHouseholdId(item.id);
                  setInviteLink('');
                  setNotice(null);
                }}
              />
            ))}
          </View>
          <Text style={styles.label}>Создать новый бюджет</Text>
          <TextInput
            value={newHouseholdName}
            onChangeText={setNewHouseholdName}
            placeholder="Например, Дача"
            maxLength={80}
            style={styles.input}
          />
          <Pressable
            disabled={saving}
            onPress={() => void createHousehold()}
            style={[styles.primaryButton, saving && styles.disabled]}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryButtonText}>Создать бюджет</Text>
            )}
          </Pressable>
        </View>

        {archived.length ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Архив бюджетов</Text>
            {archived.map((item) => (
              <View key={item.id} style={styles.archivedRow}>
                <View style={styles.memberInfo}>
                  <Text style={styles.memberName}>{item.name}</Text>
                  <Text style={styles.muted}>
                    {item.role === 'owner' ? 'Вы владелец' : 'Восстановить может владелец'}
                  </Text>
                </View>
                {item.role === 'owner' ? (
                  <Pressable disabled={saving} onPress={() => void restoreHousehold(item)}>
                    <Text style={styles.link}>Восстановить</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator color={colors.accent} style={styles.loader} />
        ) : householdId && householdName ? (
          <>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Настройки бюджета</Text>
              <Text style={styles.label}>Название</Text>
              <TextInput
                value={nameDraft}
                onChangeText={setNameDraft}
                editable={isOwner}
                maxLength={80}
                style={[styles.input, !isOwner && styles.readOnly]}
              />
              {isOwner ? (
                <Pressable
                  disabled={saving || nameDraft.trim() === householdName}
                  onPress={() => void saveName()}
                  style={styles.secondaryButton}
                >
                  <Text style={styles.secondaryButtonText}>Сохранить название</Text>
                </Pressable>
              ) : (
                <Text style={styles.muted}>Изменять название может только владелец.</Text>
              )}
              {isOwner && households.length > 1 ? (
                <Pressable onPress={archiveHousehold} style={styles.dangerButton}>
                  <Text style={styles.dangerText}>Архивировать бюджет</Text>
                </Pressable>
              ) : null}
            </View>

            {canInvite ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Пригласить участника</Text>
                <Text style={styles.muted}>
                  Ссылка действует 7 дней и используется один раз. Если указан email, участник
                  должен войти именно с него.
                </Text>
                <Text style={styles.label}>Email · необязательно</Text>
                <TextInput
                  value={inviteEmail}
                  onChangeText={setInviteEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="name@example.com"
                  style={styles.input}
                />
                <Pressable
                  disabled={saving}
                  onPress={() => void createInvite()}
                  style={[styles.primaryButton, saving && styles.disabled]}
                >
                  {saving ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Создать приглашение</Text>
                  )}
                </Pressable>
                {inviteLink ? (
                  <View style={styles.inviteBox}>
                    <Text selectable style={styles.inviteLink}>
                      {inviteLink}
                    </Text>
                    <Pressable onPress={() => void shareInvite()} style={styles.secondaryButton}>
                      <Text style={styles.secondaryButtonText}>Поделиться ссылкой</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={styles.card}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Участники</Text>
                <Text style={styles.muted}>{members.length}</Text>
              </View>
              {members.map((member) => (
                <View key={member.user_id} style={styles.memberCard}>
                  <View style={styles.memberHeader}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {(member.display_name || member.user_id).slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.memberInfo}>
                      <Text style={styles.memberName}>
                        {member.display_name || 'Участник Bullget'}
                        {member.user_id === user?.id ? ' · вы' : ''}
                      </Text>
                      <Text style={styles.muted}>
                        {member.role === 'owner' ? 'Владелец' : 'Участник'} · с{' '}
                        {new Date(member.joined_at).toLocaleDateString('ru-RU')}
                      </Text>
                    </View>
                  </View>
                  {member.role === 'owner' ? (
                    <Text style={styles.ownerLabel}>Полный доступ</Text>
                  ) : isOwner ? (
                    <View style={styles.permissions}>
                      <PermissionToggle
                        label="Управление счетами"
                        value={member.can_manage_accounts}
                        disabled={savingMemberId === member.user_id}
                        onChange={(value) =>
                          void updatePermission(member, 'can_manage_accounts', value)
                        }
                      />
                      <PermissionToggle
                        label="Управление бюджетами"
                        value={member.can_manage_budgets}
                        disabled={savingMemberId === member.user_id}
                        onChange={(value) =>
                          void updatePermission(member, 'can_manage_budgets', value)
                        }
                      />
                      <PermissionToggle
                        label="Приглашать участников"
                        value={member.can_invite_members}
                        disabled={savingMemberId === member.user_id}
                        onChange={(value) =>
                          void updatePermission(member, 'can_invite_members', value)
                        }
                      />
                      <Pressable
                        disabled={savingMemberId === member.user_id}
                        onPress={() => removeMember(member)}
                      >
                        <Text style={styles.dangerText}>Удалить участника</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Text style={styles.muted}>Доступ участника</Text>
                  )}
                </View>
              ))}
            </View>
          </>
        ) : (
          <View style={styles.card}>
            <Text style={styles.muted}>Выберите активный бюджет или создайте новый.</Text>
          </View>
        )}
      </ScrollView>
    </Page>
  );
}

function Choice({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.choice, active && styles.choiceActive]}>
      <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text>
    </Pressable>
  );
}
function PermissionToggle({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Pressable disabled={disabled} onPress={() => onChange(!value)} style={styles.permissionRow}>
      <Text style={styles.permissionLabel}>{label}</Text>
      <View style={[styles.toggle, value && styles.toggleActive]}>
        <View style={[styles.toggleKnob, value && styles.toggleKnobActive]} />
      </View>
    </Pressable>
  );
}
function Message({
  text,
  danger,
  onDismiss,
}: {
  text: string;
  danger?: boolean;
  onDismiss: () => void;
}) {
  return (
    <View style={[styles.message, danger && styles.errorMessage]}>
      <Text style={[styles.messageText, danger && styles.errorText]}>{text}</Text>
      <Pressable onPress={onDismiss}>
        <Text style={styles.link}>Скрыть</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingBottom: spacing.md },
  backButton: { alignSelf: 'flex-start', marginBottom: 16 },
  backText: { color: colors.accent, fontSize: 14, fontWeight: '800' },
  eyebrow: { color: colors.accentSoft, fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 7 },
  subtitle: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginTop: 6 },
  content: { paddingBottom: spacing.xl, gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 8,
  },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 5 },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 14,
  },
  readOnly: { opacity: 0.65 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  choice: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  choiceActive: { backgroundColor: colors.surfaceMuted, borderColor: colors.accent },
  choiceText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  choiceTextActive: { color: colors.accent },
  primaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 5,
  },
  primaryButtonText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  secondaryButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  secondaryButtonText: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  dangerButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 8,
  },
  dangerText: { color: colors.danger, fontSize: 12, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  archivedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  memberCard: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, gap: 9 },
  memberHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.accent, fontWeight: '800' },
  memberInfo: { flex: 1, gap: 3 },
  memberName: { color: colors.text, fontSize: 14, fontWeight: '700' },
  muted: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  ownerLabel: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  permissions: { gap: 8, paddingLeft: 46 },
  permissionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  permissionLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  toggle: {
    width: 38,
    height: 22,
    borderRadius: 12,
    backgroundColor: colors.border,
    justifyContent: 'center',
    padding: 3,
  },
  toggleActive: { backgroundColor: colors.accent },
  toggleKnob: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff' },
  toggleKnobActive: { alignSelf: 'flex-end' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  inviteBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 10,
    gap: 7,
    marginTop: 6,
  },
  inviteLink: { color: colors.text, fontSize: 12, lineHeight: 18 },
  link: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  message: { backgroundColor: colors.surfaceMuted, borderRadius: 11, padding: 12, gap: 7 },
  messageText: { color: colors.accent, fontSize: 12, lineHeight: 18 },
  errorMessage: { backgroundColor: '#FCE8E6' },
  errorText: { color: colors.danger },
  loader: { padding: spacing.lg },
});
