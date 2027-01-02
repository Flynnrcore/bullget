import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '@/shared/api';
import { getErrorMessage } from '@/shared/lib/getErrorMessage';
import { ensurePersonalHousehold } from '@/app/auth/ensurePersonalHousehold';
import './AuthPage.css';

type AuthMode = 'login' | 'register';

export const AuthPage = ({ mode }: { mode: AuthMode }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const isRegister = mode === 'register';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);

    try {
      if (isRegister) {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() } },
        });
        if (authError) throw authError;
        if (data.session) {
          await ensurePersonalHousehold();
          const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
          navigate(from || '/cabinet', { replace: true });
        } else {
          setNotice(
            'Аккаунт создан. Подтвердите адрес почты, затем вернитесь по ссылке приглашения, чтобы принять его.',
          );
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;
        await ensurePersonalHousehold();
        const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
        navigate(from || '/cabinet', { replace: true });
      }
    } catch (caught) {
      setError(getErrorMessage(caught, 'Не удалось выполнить запрос. Попробуйте ещё раз.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" to="/">
          бульджет
        </Link>
        <h1>{isRegister ? 'Создать аккаунт' : 'С возвращением!'}</h1>
        <p className="auth-description">
          {isRegister
            ? 'Начните управлять личными и семейными финансами.'
            : 'Войдите, чтобы продолжить работу с бюджетом.'}
        </p>
        <form className="auth-form" onSubmit={handleSubmit}>
          {isRegister && (
            <label>
              Имя
              <input
                autoComplete="name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Как к вам обращаться"
                maxLength={80}
              />
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
            />
          </label>
          <label>
            Пароль
            <input
              type="password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Не менее 8 символов"
            />
          </label>
          {error && (
            <p className="auth-message auth-message--error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="auth-message" role="status">
              {notice}
            </p>
          )}
          <button className="auth-submit" type="submit" disabled={submitting}>
            {submitting ? 'Подождите...' : isRegister ? 'Зарегистрироваться' : 'Войти'}
          </button>
        </form>
        <p className="auth-switch">
          {isRegister ? 'Уже есть аккаунт?' : 'Впервые в Бульджете?'}{' '}
          <Link to={isRegister ? '/login' : '/register'} state={location.state}>
            {isRegister ? 'Войти' : 'Создать аккаунт'}
          </Link>
        </p>
        <Link className="auth-back" to="/">
          ← На главную
        </Link>
      </section>
    </main>
  );
};
