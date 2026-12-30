// Тесты SDK на поддельном HTTP-сервере: пути и тела запросов, номера, ошибки, токен, подпись вебхуков.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { inspect } from "node:util";
import { Notificator, NotificatorError, toChatId, toDigits, verifyWebhook } from "../dist/index.js";
import { internals, parseRetryAfter } from "../dist/internal.js";

const TOKEN = "tok3n-s3cr3t-value";

// Сервер отвечает по очереди заданными ответами и запоминает запросы.
async function fakeServer(replies) {
  const seen = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : undefined, type: req.headers["content-type"] });
      const [status, payload] = replies.shift() ?? [200, {}];
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(typeof payload === "string" ? payload : JSON.stringify(payload));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, seen, close: () => new Promise((r) => server.close(r)) };
}

test("каждый метод — свой путь и тело", async () => {
  const srv = await fakeServer([
    [200, { stateInstance: "authorized" }],
    [200, { type: "alreadyLogged", message: "instance account already authorized" }],
    [200, { isLogout: true }],
    [200, { existsWhatsapp: true }],
    [200, { idMessage: "3EB0" }],
    [200, { idMessage: "3EB1" }],
  ]);
  try {
    const n = new Notificator({ apiUrl: srv.url + "/", idInstance: 1100000001, apiToken: TOKEN });
    assert.deepEqual(await n.getState(), { stateInstance: "authorized" });
    assert.equal((await n.getQr()).type, "alreadyLogged");
    assert.deepEqual(await n.logout(), { isLogout: true });
    assert.deepEqual(await n.checkWhatsapp("+996 555 123-456"), { existsWhatsapp: true });
    assert.deepEqual(await n.sendMessage("+996 (555) 123-456", "Здравствуйте!"), { idMessage: "3EB0" });
    await n.sendMessage("996555123456@c.us", "Ещё");
    const p = `/waInstance1100000001`;
    assert.deepEqual(
      srv.seen.map((r) => `${r.method} ${r.url}`),
      [
        `GET ${p}/getStateInstance/${TOKEN}`,
        `GET ${p}/qr/${TOKEN}`,
        `GET ${p}/logout/${TOKEN}`,
        `POST ${p}/checkWhatsapp/${TOKEN}`,
        `POST ${p}/sendMessage/${TOKEN}`,
        `POST ${p}/sendMessage/${TOKEN}`,
      ],
    );
    assert.equal(srv.seen[0].body, undefined);
    assert.deepEqual(srv.seen[3].body, { phoneNumber: 996555123456 });
    assert.equal(srv.seen[3].type, "application/json");
    assert.deepEqual(srv.seen[4].body, { chatId: "996555123456@c.us", message: "Здравствуйте!" });
    assert.deepEqual(srv.seen[5].body, { chatId: "996555123456@c.us", message: "Ещё" });
  } finally {
    await srv.close();
  }
});

test("номер приводится к формату сервера, неверный — ошибка до запроса", async () => {
  assert.equal(toDigits("+996 555 123-456"), "996555123456");
  assert.equal(toDigits("(996) 555-123-456"), "996555123456");
  assert.equal(toDigits(996555123456), "996555123456");
  assert.equal(toDigits("996555123456@c.us"), "996555123456");
  assert.equal(toChatId("+7 (914) 764-14-79"), "79147641479@c.us");
  assert.equal(toChatId("120363000000000000@g.us"), "120363000000000000@g.us"); // готовый адрес — как есть
  for (const bad of ["", "1234567", "1234567890123456", "+996 555 12x 456", "996.555.123.456", 1.5]) {
    assert.throws(() => toDigits(bad), (e) => e instanceof NotificatorError && e.code === "invalid_phone" && e.status === 0, String(bad));
  }
  const srv = await fakeServer([]);
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: "7", apiToken: TOKEN });
    await assert.rejects(n.sendMessage("12-34", "текст"), { code: "invalid_phone" });
    await assert.rejects(n.checkWhatsapp("abc"), { code: "invalid_phone" });
    await assert.rejects(n.sendMessage("996555123456", "   "), { code: "invalid_request" });
    assert.equal(srv.seen.length, 0, "запросов быть не должно");
  } finally {
    await srv.close();
  }
});

test("ошибка сервера — code и status; токена нет ни в ошибке, ни в выводе клиента", async () => {
  const srv = await fakeServer([
    [403, { code: "account_blocked", error: "account is blocked, contact support" }],
    [409, { code: "not_authorized", error: `phone number is not linked ${TOKEN}` }],
    [502, "<html>bad gateway</html>"],
    [200, "not json"],
  ]);
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 42, apiToken: TOKEN });
    const e1 = await n.sendMessage("996555123456", "x").catch((e) => e);
    assert.ok(e1 instanceof NotificatorError);
    assert.equal(e1.status, 403);
    assert.equal(e1.code, "account_blocked");
    assert.equal(e1.message, "account is blocked, contact support");
    assert.equal(e1.isTestModeLimit, false);
    const e2 = await n.getState().catch((e) => e);
    assert.equal(e2.code, "not_authorized");
    assert.equal(e2.status, 409);
    const e3 = await n.getState().catch((e) => e);
    assert.deepEqual([e3.status, e3.code], [502, "http_error"]);
    const e4 = await n.getState().catch((e) => e);
    assert.deepEqual([e4.status, e4.code], [200, "invalid_response"]);
    for (const e of [e1, e2, e3, e4]) {
      assert.ok(!`${e.message} ${e.stack} ${inspect(e)}`.includes(TOKEN), "токен в ошибке");
    }
    assert.ok(!`${n} ${inspect(n)} ${JSON.stringify(n)}`.includes(TOKEN), "токен в выводе клиента");
  } finally {
    await srv.close();
  }
  // Сервера нет: сетевая ошибка без токена.
  const n = new Notificator({ apiUrl: srv.url, idInstance: 42, apiToken: TOKEN, timeoutMs: 2000 });
  const e = await n.getState().catch((x) => x);
  assert.deepEqual([e.status, e.code], [0, "network_error"]);
  assert.ok(!`${e.message} ${e.stack}`.includes(TOKEN));
});

test("таймаут — code timeout", async () => {
  const server = createServer(() => {}); // не отвечает
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const n = new Notificator({ apiUrl: `http://127.0.0.1:${server.address().port}`, idInstance: 1, apiToken: TOKEN, timeoutMs: 100 });
    await assert.rejects(n.getState(), { code: "timeout", status: 0 });
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});

test("verifyWebhook: верная, неверная, пустая подпись", () => {
  const secret = "whsec";
  const body = '{"typeWebhook":"stateInstanceChanged","stateInstance":"authorized"}';
  const sig = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(verifyWebhook(body, sig, secret), true);
  assert.equal(verifyWebhook(Buffer.from(body), sig.toUpperCase().replace("SHA256=", "sha256="), secret), true);
  assert.equal(verifyWebhook(body + " ", sig, secret), false);
  assert.equal(verifyWebhook(body, sig, "other"), false);
  assert.equal(verifyWebhook(body, "sha256=" + "0".repeat(64), secret), false);
  assert.equal(verifyWebhook(body, sig.slice("sha256=".length), secret), false);
  assert.equal(verifyWebhook(body, "", secret), false);
  assert.equal(verifyWebhook(body, undefined, secret), false);
  assert.equal(verifyWebhook(body, sig, ""), false);
});

test("неверные настройки клиента", () => {
  assert.throws(() => new Notificator({ idInstance: "abc", apiToken: TOKEN }), { code: "invalid_config" });
  assert.throws(() => new Notificator({ idInstance: 1, apiToken: "" }), { code: "invalid_config" });
  assert.equal(new Notificator({ idInstance: 1, apiToken: TOKEN }).apiUrl, "https://server.notificator.org");
});

// Сервер с заголовками ответа: [status, payload, headers].
async function headerServer(replies) {
  const seen = [];
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      seen.push(req.url);
      const [status, payload, headers = {}] = replies.shift() ?? [200, {}];
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(payload));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => new Promise((r) => server.close(r)) };
}

test("тестовый режим: коды, retryAfter (тело и заголовок), recipients", async () => {
  const srv = await headerServer([
    [403, { code: "test_recipients_limit", error: "only 3 recipients", recipients: ["996555000001", "996555000002", "996555000003"] }],
    [429, { code: "test_rate_limit", error: "1 request per 15 s", retryAfter: 11 }, { "Retry-After": "11" }],
    [429, { code: "test_daily_limit", error: "100 per day" }, { "Retry-After": "3600" }],
    [429, { code: "instance_create_limit", error: "3 per day", retryAfter: 86000 }],
    [409, { code: "not_authorized", error: "not linked" }],
  ]);
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 1, apiToken: TOKEN });
    const e1 = await n.sendMessage("996555000004", "x").catch((e) => e);
    assert.deepEqual([e1.status, e1.code, e1.isTestModeLimit], [403, "test_recipients_limit", true]);
    assert.deepEqual(e1.recipients, ["996555000001", "996555000002", "996555000003"]);
    assert.equal(e1.retryAfter, undefined);
    const e2 = await n.sendMessage("996555000001", "x").catch((e) => e);
    assert.deepEqual([e2.status, e2.code, e2.retryAfter, e2.isTestModeLimit], [429, "test_rate_limit", 11, true]);
    const e3 = await n.checkWhatsapp("996555000001").catch((e) => e);
    assert.deepEqual([e3.code, e3.retryAfter], ["test_daily_limit", 3600]); // только из заголовка
    const e4 = await n.getState().catch((e) => e);
    assert.deepEqual([e4.code, e4.retryAfter, e4.isTestModeLimit], ["instance_create_limit", 86000, false]);
    const e5 = await n.getState().catch((e) => e);
    assert.deepEqual([e5.code, e5.retryAfter, e5.recipients, e5.isTestModeLimit], ["not_authorized", undefined, undefined, false]);
  } finally {
    await srv.close();
  }
  assert.equal(parseRetryAfter(undefined, "7"), 7);
  assert.equal(parseRetryAfter(2.2, "7"), 3); // тело важнее, округление вверх
  assert.equal(parseRetryAfter(undefined, new Date(Date.UTC(2026, 11, 3, 10, 0, 30)).toUTCString(), Date.UTC(2026, 11, 3, 10, 0, 0)), 30);
  assert.equal(parseRetryAfter(undefined, "завтра"), undefined);
  assert.equal(parseRetryAfter(undefined, null), undefined);
});

test("waitOnTestRateLimit: ждёт retryAfter и повторяет один раз; daily и recipients — никогда", async () => {
  const slept = [];
  const realSleep = internals.sleep;
  internals.sleep = async (ms) => { slept.push(ms); };
  const rate = [429, { code: "test_rate_limit", error: "wait", retryAfter: 9 }, { "Retry-After": "9" }];

  // Выключено (по умолчанию): ошибка сразу, один запрос.
  let srv = await headerServer([rate, [200, { idMessage: "A" }]]);
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 1, apiToken: TOKEN });
    await assert.rejects(n.sendMessage("996555000001", "x"), { code: "test_rate_limit" });
    assert.deepEqual([srv.seen.length, slept.length], [1, 0]);
  } finally {
    await srv.close();
  }
  // Включено: пауза 9 с, повтор — успех.
  srv = await headerServer([rate, [200, { idMessage: "B" }]]);
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 1, apiToken: TOKEN, waitOnTestRateLimit: true });
    assert.deepEqual(await n.sendMessage("996555000001", "x"), { idMessage: "B" });
    assert.deepEqual([srv.seen.length, slept], [2, [9000]]);
  } finally {
    await srv.close();
  }
  // Повтор тоже упёрся в интервал — второй раз не ждём, ошибка вызывающему.
  slept.length = 0;
  srv = await headerServer([rate, rate, [200, { idMessage: "C" }]]);
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 1, apiToken: TOKEN, waitOnTestRateLimit: true });
    await assert.rejects(n.checkWhatsapp("996555000001"), { code: "test_rate_limit" });
    assert.deepEqual([srv.seen.length, slept], [2, [9000]]);
  } finally {
    await srv.close();
  }
  // Суточный предел и чужие номера не повторяются даже с опцией.
  slept.length = 0;
  srv = await headerServer([
    [429, { code: "test_daily_limit", error: "day", retryAfter: 5 }],
    [403, { code: "test_recipients_limit", error: "3", recipients: [] }],
    [200, { idMessage: "D" }],
  ]);
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 1, apiToken: TOKEN, waitOnTestRateLimit: true });
    await assert.rejects(n.sendMessage("996555000001", "x"), { code: "test_daily_limit" });
    await assert.rejects(n.sendMessage("996555000009", "x"), { code: "test_recipients_limit" });
    assert.deepEqual([srv.seen.length, slept.length], [2, 0]);
  } finally {
    await srv.close();
    internals.sleep = realSleep;
  }
});

// ---- Telegram и общие ограничения отправки ----

test("checkAccount: путь и тело; номер в любом виде", async () => {
  const srv = await fakeServer([[200, { exists: true }], [200, { exists: false }]]);
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 5, apiToken: TOKEN });
    assert.deepEqual(await n.checkAccount("+996 555 123-456"), { exists: true });
    assert.deepEqual(await n.checkAccount("996555123456@c.us"), { exists: false });
    for (const bad of ["@aibek_shop", "123456789@tg", "abc"]) {
      await assert.rejects(n.checkAccount(bad), { code: "invalid_phone", status: 0 });
    }
    assert.deepEqual(srv.seen.map((r) => `${r.method} ${r.url}`), Array(2).fill(`POST /waInstance5/checkAccount/${TOKEN}`));
    assert.deepEqual(srv.seen.map((r) => r.body), Array(2).fill({ phoneNumber: 996555123456 }));
  } finally {
    await srv.close();
  }
});

test("sendMessage: номер, <id>@tg и @username", async () => {
  const cases = [
    ["+996 555 123-456", "996555123456@c.us"],
    ["996555123456@c.us", "996555123456@c.us"],
    ["123456789@tg", "123456789@tg"],
    ["@aibek_shop", "@aibek_shop"],
    ["  @Aibek_Shop  ", "@Aibek_Shop"],
  ];
  const srv = await fakeServer(cases.map(() => [200, { idMessage: "1234" }]));
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 5, apiToken: TOKEN });
    for (const [to, chatId] of cases) {
      assert.equal(toChatId(to), chatId);
      assert.deepEqual(await n.sendMessage(to, "Привет"), { idMessage: "1234" });
    }
    assert.deepEqual(srv.seen.map((r) => r.body), cases.map(([, chatId]) => ({ chatId, message: "Привет" })));
  } finally {
    await srv.close();
  }
});

test("ошибки Telegram и ограничений: code, status, retryAfter; повтора нет", async () => {
  const cases = [
    [400, "not_on_telegram", undefined, {}],
    [400, "chat_unknown", undefined, {}],
    [400, "message_too_long", undefined, {}],
    [400, "unsupported_channel", undefined, {}],
    [429, "new_recipients_limit", 3600, { retryAfter: 3600 }],
    [429, "sending_paused", 86400, { retryAfter: 86400 }],
    [429, "too_many_requests", 3, { retryAfter: 3 }],
  ];
  const srv = await fakeServer(cases.map(([status, code, , extra]) => [status, { code, error: code, ...extra }]));
  const slept = [];
  const realSleep = internals.sleep;
  internals.sleep = async (ms) => { slept.push(ms); };
  try {
    const n = new Notificator({ apiUrl: srv.url, idInstance: 5, apiToken: TOKEN, waitOnTestRateLimit: true });
    for (const [status, code, retryAfter] of cases) {
      const e = await n.sendMessage("@aibek_shop", "x").catch((x) => x);
      assert.deepEqual([e.status, e.code, e.retryAfter, e.isTestModeLimit], [status, code, retryAfter, false]);
    }
    assert.deepEqual([srv.seen.length, slept.length], [cases.length, 0]);
  } finally {
    internals.sleep = realSleep;
    await srv.close();
  }
  // Только заголовок Retry-After.
  const hdr = await headerServer([[429, { code: "new_recipients_limit", error: "x" }, { "Retry-After": "120" }], [429, { code: "sending_paused", error: "x" }, { "Retry-After": "60" }]]);
  try {
    const n = new Notificator({ apiUrl: hdr.url, idInstance: 5, apiToken: TOKEN });
    await assert.rejects(n.sendMessage("123456789@tg", "x"), { code: "new_recipients_limit", retryAfter: 120 });
    await assert.rejects(n.sendMessage("123456789@tg", "x"), { code: "sending_paused", retryAfter: 60 });
  } finally {
    await hdr.close();
  }
});

test("вебхук Telegram: подпись проверяется, поля разбираются", () => {
  const body = JSON.stringify({ typeWebhook: "incomingMessageReceived", instanceData: { idInstance: 5, wid: "996555000111@c.us", typeInstance: "telegram" },
    timestamp: 1, idMessage: "77", senderData: { chatId: "123456789@tg", sender: "123456789@tg", senderName: "Айбек" },
    messageData: { typeMessage: "textMessage", textMessageData: { textMessage: "Привет" } } });
  assert.equal(verifyWebhook(body, "sha256=" + createHmac("sha256", "s").update(body).digest("hex"), "s"), true);
  const ev = JSON.parse(body);
  assert.deepEqual([ev.instanceData.typeInstance, toChatId(ev.senderData.chatId)], ["telegram", "123456789@tg"]);
});
