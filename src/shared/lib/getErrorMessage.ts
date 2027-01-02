type ErrorLike = {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
};

const messages: Array<[RegExp, string]> = [
  [
    /unlink this account from its savings goal before archiving it/i,
    'Сначала отвяжите счёт от накопительной цели, затем повторите архивацию.',
  ],
  [
    /account.*linked.*savings goal|savings goal.*account/i,
    'Этот счёт связан с накопительной целью. Сначала отвяжите его от цели.',
  ],
  [
    /invalid login credentials|invalid email or password/i,
    'Неверный email или пароль. Проверьте данные и попробуйте ещё раз.',
  ],
  [/email not confirmed/i, 'Подтвердите адрес электронной почты, прежде чем войти.'],
  [
    /user already registered|already been registered/i,
    'Аккаунт с таким email уже существует. Попробуйте войти.',
  ],
  [
    /password should be at least|password.*characters/i,
    'Пароль слишком короткий. Используйте не менее 8 символов.',
  ],
  [
    /email rate limit exceeded|rate limit/i,
    'Слишком много попыток. Подождите немного и повторите.',
  ],
  [/jwt expired|token has expired|refresh token/i, 'Сессия истекла. Войдите в аккаунт повторно.'],
  [
    /not authenticated|unauthorized|authentication required/i,
    'Для выполнения действия необходимо войти в аккаунт.',
  ],
  [
    /permission denied|row-level security|row level security|violates.*policy/i,
    'Недостаточно прав для выполнения этого действия. Проверьте доступ к выбранному бюджету.',
  ],
  [
    /duplicate key|unique constraint/i,
    'Такая запись уже существует. Проверьте данные и попробуйте ещё раз.',
  ],
  [
    /foreign key constraint/i,
    'Нельзя выполнить действие: эта запись используется в других данных.',
  ],
  [
    /check constraint/i,
    'Некоторые данные не соответствуют допустимым значениям. Проверьте заполненные поля.',
  ],
  [
    /network request failed|failed to fetch|fetch failed|networkerror/i,
    'Не удалось связаться с сервером. Проверьте подключение к интернету и повторите попытку.',
  ],
  [/timeout|timed out/i, 'Сервер долго не отвечает. Попробуйте ещё раз позже.'],
  [/service unavailable|502|503/i, 'Сервис временно недоступен. Попробуйте ещё раз позже.'],
  [
    /could not find the .* column|schema cache/i,
    'Не удалось обработать запрос из-за несоответствия версии данных. Обновите страницу.',
  ],
  [
    /no rows|zero rows|multiple \(or no\) rows/i,
    'Запись не найдена или больше недоступна. Обновите страницу.',
  ],
];

export const getErrorMessage = (
  error: unknown,
  fallback = 'Не удалось выполнить действие. Попробуйте ещё раз.',
) => {
  if (typeof error === 'string') {
    const known = messages.find(([pattern]) => pattern.test(error));
    if (known) return known[1];
    return /[А-Яа-яЁё]/.test(error) ? error : fallback;
  }

  if (error && typeof error === 'object') {
    const value = error as ErrorLike;
    const source = [value.message, value.details, value.hint].filter(Boolean).join(' ');
    const known = messages.find(([pattern]) => pattern.test(source));
    if (known) return known[1];

    // P0001 is used by PostgreSQL for application-level business rules.
    if (value.code === 'P0001') {
      return /savings goal/i.test(source)
        ? 'Сначала отвяжите счёт от накопительной цели, затем повторите архивацию.'
        : 'Невозможно выполнить действие из-за ограничения бизнес-правил.';
    }
    if (value.code === '23505')
      return 'Такая запись уже существует. Проверьте данные и попробуйте ещё раз.';
    if (value.code === '23503')
      return 'Нельзя выполнить действие: эта запись используется в других данных.';
    if (value.code === '23514')
      return 'Некоторые данные не соответствуют допустимым значениям. Проверьте заполненные поля.';
    if (value.code === '42501' || value.code === 'PGRST301')
      return 'Недостаточно прав для выполнения этого действия.';
    if (value.status === 401) return 'Сессия истекла. Войдите в аккаунт повторно.';
    if (value.status === 403) return 'Недостаточно прав для выполнения этого действия.';
    if (value.status === 429) return 'Слишком много запросов. Подождите немного и повторите.';
    if (value.status && value.status >= 500)
      return 'На сервере произошла ошибка. Попробуйте ещё раз позже.';
    if (source && /[А-Яа-яЁё]/.test(source)) return value.message || fallback;
  }

  return fallback;
};
