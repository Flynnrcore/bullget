type ErrorShape = {
  code?: string;
  message?: string;
  status?: number;
};

const messages: Array<[RegExp, string]> = [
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
  [/invalid email|email address/i, 'Проверьте правильность адреса электронной почты.'],
  [
    /network request failed|failed to fetch|fetch failed|networkerror/i,
    'Не удалось связаться с сервером. Проверьте подключение к интернету.',
  ],
  [/user not found/i, 'Аккаунт с таким email не найден. Проверьте адрес или зарегистрируйтесь.'],
];

export function getMobileErrorMessage(error: unknown) {
  const message =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object'
        ? ((error as ErrorShape).message ?? '')
        : '';

  const known = messages.find(([pattern]) => pattern.test(message));
  if (known) return known[1];

  if (error && typeof error === 'object') {
    const value = error as ErrorShape;
    if (value.status === 429) return 'Слишком много попыток. Подождите немного и повторите.';
    if (value.status && value.status >= 500) return 'Сервис временно недоступен. Попробуйте позже.';
  }

  return 'Не удалось выполнить запрос. Проверьте данные и подключение к интернету.';
}
