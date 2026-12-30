# notificator-node — Node.js SDK для Notificator

Notificator — сервис, через который бизнес отправляет сообщения **WhatsApp** и **Telegram** со своего номера или
аккаунта по HTTP API и получает ответы вебхуками. Этот пакет — официальный SDK Notificator для Node.js: отправка
текстовых сообщений, проверка номера, состояние подключения, QR для привязки и проверка подписи вебхуков.
Попробовать можно без оплаты, в [тестовом режиме](#тестовый-режим).

*Node.js SDK for [Notificator](https://notificator.org): send WhatsApp and Telegram messages over an HTTP API and verify
webhook signatures. The documentation is in Russian.*

Notificator использует Telegram API и не связан с Telegram.

- Node.js 18+, ESM, типы TypeScript в комплекте.
- Ноль зависимостей: запросы — встроенный `fetch`, подпись — `node:crypto`.

## Установка

```bash
npm install notificator-sdk
```

## Быстрый старт

1. В [кабинете](https://home.notificator.org) создайте подключение — WhatsApp или Telegram — и отсканируйте QR.
2. Возьмите у подключения ID и API-токен и положите в переменные окружения `NOTIFICATOR_ID_INSTANCE` и
   `NOTIFICATOR_API_TOKEN`. Токен не пишите в код.

Мессенджер задаётся подключением: код один и тот же, отличаются только ID, токен и то, кому можно написать.

### WhatsApp

```js
// whatsapp.mjs — запуск: node whatsapp.mjs
import { Notificator, NotificatorError } from "notificator-sdk";

const notificator = new Notificator({
  apiUrl: process.env.NOTIFICATOR_API_URL, // можно не задавать
  idInstance: process.env.NOTIFICATOR_ID_INSTANCE, // подключение WhatsApp
  apiToken: process.env.NOTIFICATOR_API_TOKEN,
});

try {
  const { idMessage } = await notificator.sendMessage("+996 555 123-456", "Здравствуйте! Ваш заказ готов.");
  console.log("Отправлено:", idMessage);
} catch (err) {
  if (!(err instanceof NotificatorError)) throw err;
  console.error(err.code, err.message);
  process.exitCode = 1;
}
```

### Telegram

```js
// telegram.mjs — запуск: node telegram.mjs
import { Notificator, NotificatorError } from "notificator-sdk";

const notificator = new Notificator({
  apiUrl: process.env.NOTIFICATOR_API_URL, // можно не задавать
  idInstance: process.env.NOTIFICATOR_ID_INSTANCE, // подключение Telegram
  apiToken: process.env.NOTIFICATOR_API_TOKEN,
});

try {
  const { idMessage } = await notificator.sendMessage("+996 555 123-456", "Здравствуйте! Ваш заказ готов."); // после оплаты можно и по нику: "@aibek_shop"
  console.log("Отправлено:", idMessage);
} catch (err) {
  if (!(err instanceof NotificatorError)) throw err;
  console.error(err.code, err.message);
  process.exitCode = 1;
}
```

## Настройка

ID подключения и API-токен — в кабинете, на странице подключения. Храните их в переменных окружения, не в коде:

```bash
NOTIFICATOR_API_URL=https://server.notificator.org   # можно не задавать — это адрес по умолчанию
NOTIFICATOR_ID_INSTANCE=1100000001
NOTIFICATOR_API_TOKEN=...
```

```js
import { Notificator } from "notificator-sdk";

const notificator = new Notificator({
  apiUrl: process.env.NOTIFICATOR_API_URL, // по умолчанию https://server.notificator.org
  idInstance: process.env.NOTIFICATOR_ID_INSTANCE,
  apiToken: process.env.NOTIFICATOR_API_TOKEN,
  timeoutMs: 30_000, // по умолчанию 30 секунд
  waitOnTestRateLimit: false, // тестовый режим: при test_rate_limit подождать и повторить (см. ниже)
});
```

## Отправка сообщения

```js
const { idMessage } = await notificator.sendMessage("+996 555 123-456", "Здравствуйте! Ваш заказ готов.");
```

Номер — в любом виде: `+996 555 123-456`, `(996) 555-123-456`, `996555123456` или готовый `chatId`
`996555123456@c.us`. SDK сам приводит его к формату сервера; неверный номер (меньше 8 или больше 15 цифр, буквы)
— ошибка `invalid_phone` ещё до запроса. Текст — от 1 до 20 000 символов.

Проверить номер заранее, без запроса: `toDigits(phone)` вернёт только цифры, `toChatId(to)` — готовый `chatId`; неверный номер — `invalid_phone`.

Без оплаты отправка и проверка номера работают в [тестовом режиме](#тестовый-режим) — с ограничениями. Оплата снимает только ограничения тестового режима; общие ограничения отправки остаются (см. [Ошибки](#ошибки) и [Telegram](#telegram)).

## Telegram

Подключение Telegram создаётся в кабинете (QR и, если он включён, облачный пароль). Методы, адрес API и формат
вебхуков те же, что у WhatsApp: один клиент SDK — одно подключение, канал задан самим подключением.
Notificator использует Telegram API и не связан с Telegram.

```js
// Клиент тот же — с idInstance и токеном подключения Telegram.
const { exists } = await notificator.checkAccount("+996 555 123-456");

await notificator.sendMessage("+996 555 123-456", "Здравствуйте!"); // по номеру
await notificator.sendMessage("@aibek_shop", "Здравствуйте!"); // по нику

// Ответ на входящее — внутри обработчика вебхука, после проверки подписи:
if (event.typeWebhook === "incomingMessageReceived" && event.instanceData.typeInstance === "telegram") {
  await notificator.sendMessage(event.senderData.chatId, "Получили, скоро ответим"); // "123456789@tg"
}
```

| | WhatsApp | Telegram |
|---|---|---|
| Получатель в `sendMessage` | номер, `…@c.us` | номер, `…@c.us`, `@username`, `<id>@tg` |
| `checkAccount` (только номер) | работает | работает; `exists: false` и у тех, кто скрыл номер |
| `checkWhatsapp` | работает | `unsupported_channel` |
| Длина текста | до 20 000 символов | обычно до 4096, длиннее — `message_too_long` |
| Статусы исходящего | `delivered`, `read` | только `read` |
| `typeInstance` в вебхуке | `whatsapp` | `telegram` |
| `chatId` входящего | `<номер>@c.us` | `<id>@tg` |
| QR в `getQr()` | обновляется примерно каждые 20 с | примерно каждые 30 с; если нужен облачный пароль — `type: "error"`, ввести его можно в кабинете |

- `idMessage` у Telegram уникален **только внутри подключения** — храните его вместе с ID подключения.
- `<id>@tg` работает для тех, кому вы уже отправляли через API, и для написавших первыми после последнего запуска
  сервера; иначе — `chat_unknown`.
- В тестовом режиме на `@username` и `<id>@tg` отправлять нельзя (`test_recipients_limit`): только по номеру.
- Ограничения Telegram действуют и после оплаты, на каждое подключение: 1 сообщение в 3 с и 60 поисков номера или
  ника в час (`too_many_requests`), 30 новых получателей в сутки по Бишкеку (`new_recipients_limit`). Если сам
  Telegram ограничил аккаунт — пауза 24 часа (`sending_paused`). У этих ошибок заполнен `retryAfter`.
- Передаются только личные чаты с людьми: группы, каналы и боты не поддерживаются.

## Состояние номера и привязка

```js
const { stateInstance } = await notificator.getState(); // "notAuthorized" | "starting" | "authorized"

const qr = await notificator.getQr();
if (qr.type === "qrCode") {
  // qr.message — PNG в base64: <img src={`data:image/png;base64,${qr.message}`} />
}

const { existsWhatsapp } = await notificator.checkWhatsapp("+996 555 123-456");
await notificator.logout(); // отвязать номер
```

| Метод | Что делает | Без оплаты |
|---|---|---|
| `getState()` | состояние номера | работает |
| `getQr()` | QR для привязки (обновляется примерно каждые 20 с) | работает |
| `logout()` | отвязать номер | работает |
| `checkAccount(phone)` | есть ли номер в мессенджере подключения | тестовый режим |
| `checkWhatsapp(phone)` | есть ли номер в WhatsApp (только WhatsApp) | тестовый режим |
| `sendMessage(to, text)` | отправить текст | тестовый режим |

## Вебхуки

Адрес вебхука, события и секрет подписи настраиваются в кабинете. Каждый запрос подписан: заголовок
`X-Notificator-Signature: sha256=<hex>` — HMAC-SHA256 тела секретом. Проверяйте подпись по **сырому** телу,
до разбора JSON:

```js
import express from "express";
import { verifyWebhook, SIGNATURE_HEADER } from "notificator-sdk";

const app = express();

app.post("/notificator/webhook", express.raw({ type: "application/json" }), (req, res) => {
  if (!verifyWebhook(req.body, req.get(SIGNATURE_HEADER), process.env.NOTIFICATOR_WEBHOOK_SECRET)) {
    return res.sendStatus(401);
  }
  /** @type {import("notificator-sdk").Webhook} */
  const event = JSON.parse(req.body.toString("utf8"));
  switch (event.typeWebhook) {
    case "incomingMessageReceived":
      console.log(event.senderData.chatId, event.messageData);
      break;
    case "outgoingMessageStatus":
      console.log(event.idMessage, event.status); // delivered | read
      break;
    case "stateInstanceChanged":
      console.log(event.stateInstance);
      break;
  }
  res.sendStatus(200); // отвечайте быстро: таймаут доставки — 10 с
});

app.listen(3000);
```

Типы событий: `IncomingMessageWebhook`, `OutgoingMessageStatusWebhook`, `StateInstanceChangedWebhook`,
`TestWebhook` (кнопка «Проверить вебхук» в кабинете) и общий `Webhook`.

## Тестовый режим

Пока подключение не оплачено, API работает **бесплатно и без срока**, но с ограничениями — на каждое подключение:

| Правило | Значение | Ошибка |
|---|---|---|
| Получатели | первые **3** разных номера, на которые сообщение **ушло**, закрепляются; на другие — нельзя | `403 test_recipients_limit` |
| Интервал | не чаще **1 запроса в 15 с** — `sendMessage`, `checkAccount` и `checkWhatsapp` вместе | `429 test_rate_limit` |
| В сутки | не больше **100** запросов (сутки по Бишкеку) | `429 test_daily_limit` |

- Номер закрепляется только после успешной отправки: `not_on_whatsapp`, `not_on_telegram`, `send_failed` и другие ошибки места не занимают.
- Интервал и суточный предел тратит **любая попытка**, дошедшая до сервера, — в том числе отказ
  `test_recipients_limit` и ошибки мессенджера. Неверный номер и пустой текст SDK отклоняет до запроса — они не тратятся.
- `checkAccount` и `checkWhatsapp` номера не закрепляют, но входят в интервал и предел.
- Закреплённые номера не меняются (сбросить может только поддержка). Оплата снимает только ограничения тестового режима,
  общие ограничения отправки (`too_many_requests`, `sending_paused`, у Telegram ещё `new_recipients_limit`) остаются.
  Подписка закончилась — снова тестовый режим с теми же номерами.
- Тестовое сообщение из кабинета считается по тем же правилам и счётчикам.
- К сообщениям ничего не добавляется — уходит ровно ваш текст.

**Как отличить от боевой ошибки.** Коды `test_*` приходят только у неоплаченного подключения — у ошибки
`err.isTestModeLimit` истинно. Все остальные ошибки такие же, как после оплаты. В ошибке есть `retryAfter` (через сколько
секунд можно снова) и `recipients` (закреплённые номера).

**Подождать и повторить.** Опция клиента `waitOnTestRateLimit: true` (по умолчанию выключена): при `test_rate_limit` SDK ждёт `retryAfter`
секунд и повторяет запрос **один раз**. Если и повтор упёрся в интервал, ошибка возвращается вам.
`test_daily_limit` и `test_recipients_limit` не повторяются никогда — ожидание их не исправит.

```js
import { Notificator, NotificatorError } from "notificator-sdk";

const notificator = new Notificator({
  idInstance: process.env.NOTIFICATOR_ID_INSTANCE,
  apiToken: process.env.NOTIFICATOR_API_TOKEN,
  waitOnTestRateLimit: true, // при test_rate_limit подождать retryAfter секунд и повторить один раз
});

try {
  await notificator.sendMessage(phone, text);
} catch (err) {
  if (err instanceof NotificatorError && err.isTestModeLimit) {
    if (err.code === "test_recipients_limit") {
      console.log("Тестовый режим: можно только на", err.recipients); // ["996555123456", …]
    } else {
      console.log(`Тестовый режим: повторите через ${err.retryAfter} с`); // test_rate_limit, test_daily_limit
    }
  } else {
    throw err;
  }
}
```

## Ошибки

Все ошибки — `NotificatorError` с полями `status` (HTTP-статус; `0` — ответа не было), `code` и `message`.
API-токен в текст ошибки не попадает.

```js
import { NotificatorError } from "notificator-sdk";

try {
  await notificator.sendMessage(phone, text);
} catch (err) {
  if (err instanceof NotificatorError && err.code === "not_on_whatsapp") {
    // номера нет в WhatsApp — повтор не поможет
  }
  throw err;
}
```

| `code` | `status` | Что значит |
|---|---|---|
| `unauthorized` | 401 | неверный ID подключения или токен |
| `account_blocked` | 403 | аккаунт заблокирован — напишите в поддержку |
| `not_authorized` | 409 | номер или аккаунт не привязан или ещё не подключился |
| `not_on_whatsapp` | 400 | номера нет в WhatsApp |
| `invalid_request` | 400 | неверный номер или текст (пустой, длиннее 20 000 символов) |
| `unsupported_chat` | 400 | отправка в такой чат пока не поддерживается (группы) |
| `invalid_chat_type` | 400 | неизвестный тип чата |
| `chat_type_disabled` | 400 | тип чата выключен администрацией |
| `test_recipients_limit` | 403 | тестовый режим: только 3 закреплённых номера — они в `recipients` |
| `test_rate_limit` | 429 | тестовый режим: не чаще 1 запроса в 15 с — повторить через `retryAfter` секунд |
| `test_daily_limit` | 429 | тестовый режим: 100 запросов за сутки исчерпаны — `retryAfter` до полуночи по Бишкеку |
| `not_on_telegram` | 400 | получателя нет в Telegram или он скрыл номер; ник не найден, это бот, группа или канал |
| `chat_unknown` | 400 | `<id>@tg` неизвестен подключению (см. «Telegram») |
| `message_too_long` | 400 | текст длиннее предела Telegram |
| `unsupported_channel` | 400 | метод не для мессенджера этого подключения (`checkWhatsapp` у Telegram) |
| `new_recipients_limit` | 429 | Telegram: предел новых получателей за сутки — `retryAfter` до полуночи по Бишкеку |
| `sending_paused` | 429 | отправка на паузе: WhatsApp — на 1 час (много номеров без WhatsApp), Telegram — на 24 часа (ограничение аккаунта); ждать `retryAfter` |
| `too_many_requests` | 429 | слишком частые запросы — повторить через `retryAfter` |
| `send_failed` | 502 | мессенджер не принял запрос — можно повторить позже |
| `internal` | 500 | ошибка сервера |
| `invalid_phone` | 0 | неверный номер — запрос не отправлялся |
| `network_error` | 0 | сеть недоступна |
| `timeout` | 0 | нет ответа за `timeoutMs` |
| `invalid_response` | — | ответ сервера не JSON |
| `http_error` | — | другой ответ с ошибкой без кода |

`retryAfter` заполняется из поля `retryAfter` ответа или заголовка `Retry-After`. Код `instance_create_limit` (429, не больше 3 новых подключений в сутки) бывает только при создании подключения в кабинете — методы SDK его не возвращают.

### Повторы

SDK сам не повторяет запросы (кроме `test_rate_limit` с опцией `waitOnTestRateLimit` — см. «Тестовый режим»). Повторять имеет смысл только `send_failed`, `network_error` и `timeout` — с паузой
и ограниченным числом попыток. Остальные ошибки повтор не исправит.

Учтите: при `timeout` и `network_error` сервер мог успеть отправить сообщение — повтор может прислать его дважды.

```js
async function sendWithRetry(to, text, attempts = 3) {
  for (let i = 1; ; i++) {
    try {
      return await notificator.sendMessage(to, text);
    } catch (err) {
      const retryable = err instanceof NotificatorError && ["send_failed", "network_error", "timeout"].includes(err.code);
      if (!retryable || i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 2000 * i)); // 2 с, 4 с, …
    }
  }
}
```

## Чего нет

- Отправляется только текст: файлы, картинки и голосовые не отправляются. У входящих с файлом приходят тип и подпись,
  сам файл не передаётся.
- Группы, каналы и боты не поддерживаются — только личные чаты.
- Нет метода массовой рассылки и отложенной отправки: сообщения уходят по одному и с [ограничениями](#ошибки).
- Нет истории переписки и опроса входящих: входящие приходят только вебхуком.
- Подключение создаётся, оплачивается и настраивается (в том числе вебхук) только в кабинете, не через SDK.
- У Telegram нет статуса «доставлено», только «прочитано».
- Только ESM: сборки CommonJS нет.

## Лицензия

MIT

## Другие языки и документация

- Node.js — https://github.com/notificator-org/notificator-node (`npm install notificator-sdk`)
- Python — https://github.com/notificator-org/notificator-python (`pip install notificator-sdk`)
- Go — https://github.com/notificator-org/notificator-go (`go get github.com/notificator-org/notificator-go`)
- Документация: https://notificator.org/developers/
  ([API](https://notificator.org/developers/api/), [вебхуки](https://notificator.org/developers/webhooks/),
  [SDK](https://notificator.org/developers/sdk/))
- Для ИИ-помощников: [инструкция для ИИ-агента одним файлом](https://notificator.org/notificator-agent.md)
  ([как ей пользоваться](https://notificator.org/developers/ai-agents/)) и https://notificator.org/llms.txt
