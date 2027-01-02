import { supabase } from '@/shared/api';

export const ensurePersonalHousehold = async () => {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!userData.user) throw new Error('Authentication required');

  const { data: memberships, error: membershipError } = await supabase
    .from('household_members')
    .select('household_id')
    .eq('user_id', userData.user.id)
    .limit(1);

  if (membershipError) throw membershipError;
  if ((memberships ?? []).length > 0) return memberships![0].household_id;

  const { data, error } = await supabase.rpc('create_personal_household', {
    household_name: 'Мой бюджет',
  });

  if (error) throw error;
  return data as string;
};
