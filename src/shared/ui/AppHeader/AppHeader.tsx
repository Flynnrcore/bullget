import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import './AppHeader.css';

type AppHeaderProps = {
  compact?: boolean;
};

export const AppHeader = ({ compact = false }: AppHeaderProps) => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      navigate('/', { replace: true });
    } catch (error) {
      console.error('Unable to sign out:', error);
      setSigningOut(false);
    }
  };

  return (
    <header className={`app-header${compact ? ' app-header--compact' : ''}`}>
      <Link className="app-header__brand" to="/" aria-label="Бульджет — на главную">
        бульджет
      </Link>

      <nav className="app-header__actions" aria-label="Основная навигация">
        {user ? (
          <>
            {!compact && (
              <Link className="app-header__link" to="/cabinet">
                Личный кабинет
              </Link>
            )}
            <button
              className="app-header__button app-header__button--secondary"
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              {signingOut ? 'Выходим...' : 'Выйти'}
            </button>
          </>
        ) : (
          <>
            <Link className="app-header__link" to="/login">
              Войти
            </Link>
            <Link className="app-header__button" to="/register">
              Начать бесплатно
            </Link>
          </>
        )}
      </nav>
    </header>
  );
};
