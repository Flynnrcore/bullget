import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { useActiveHousehold } from '@/app/household';

export const HouseholdInvitationPage = () => {
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { households, refreshHouseholds, setActiveHouseholdId } = useActiveHousehold();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [joinedHouseholdId, setJoinedHouseholdId] = useState<string | null>(null);

  useEffect(() => {
    if (!joinedHouseholdId || !households.some((item) => item.id === joinedHouseholdId)) return;
    setActiveHouseholdId(joinedHouseholdId);
    navigate('/cabinet/household', { replace: true });
  }, [joinedHouseholdId, households, setActiveHouseholdId, navigate]);

  const accept = async () => {
    setLoading(true);
    setError(null);
    const { data: joinedId, error: acceptError } = await supabase.rpc(
      'accept_household_invitation',
      { target_token: token },
    );
    setLoading(false);
    if (acceptError) {
      setError(getErrorMessage(acceptError));
      return;
    }
    setAccepted(true);
    setJoinedHouseholdId(joinedId as string);
    refreshHouseholds();
  };

  return (
    <main className="cabinet-page">
      <section className="household-manager">
        <h2>Приглашение в семейный бюджет</h2>
        {accepted ? (
          <p>Приглашение принято. Переключаем бюджет...</p>
        ) : (
          <>
            <p>Подтвердите добавление в общий бюджет. Ссылка одноразовая.</p>
            {error && (
              <p className="household-manager__error" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              disabled={loading || !/^[0-9a-f]{64}$/.test(token)}
              onClick={() => void accept()}
            >
              {loading ? 'Принимаем...' : 'Принять приглашение'}
            </button>
          </>
        )}
        <p>
          <Link to="/cabinet/overview">Перейти в кабинет</Link>
        </p>
      </section>
    </main>
  );
};
