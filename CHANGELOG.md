# История версий

## 1.0.0

Начиная с 1.0.0 несовместимые изменения выходят только со сменой первой цифры версии.

Убрано по сравнению с 0.1.0: функция `parseRetryAfter` (секунды до повтора уже есть в `err.retryAfter`) и настройка `sleep`
в `NotificatorOptions`.

Telegram: тот же код работает с подключениями обоих каналов. Прежние вызовы не изменились.

- Новый метод `checkAccount` — есть ли номер в мессенджере подключения (`exists`), оба канала.
- `sendMessage`: у Telegram получатель — номер, `@username` или `<id>@tg`.
- Типы: `CheckAccountResponse`; `typeInstance` — `"whatsapp" | "telegram"` (код, ожидавший только `"whatsapp"`, TypeScript теперь отметит).
- Описаны ошибки `not_on_telegram`, `chat_unknown`, `message_too_long`, `unsupported_channel`,
  `new_recipients_limit`, `sending_paused`, `too_many_requests`; `retryAfter` заполняется у ограничений.
- Исправлены описания: без оплаты отправка и проверка номера работают в тестовом режиме.

## 0.1.0

Первая версия: WhatsApp.
