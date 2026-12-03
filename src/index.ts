// Официальный SDK Notificator для Node.js 18+: публичный API подключения и проверка подписи вебхуков.
// Внешних зависимостей нет: запросы — встроенный fetch, подпись — node:crypto.

import { createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_API_URL = "https://server.notificator.org";
export const DEFAULT_TIMEOUT_MS = 30_000;
/** Заголовок с подписью вебхука: `sha256=<hex HMAC-SHA256 тела>`. */
export const SIGNATURE_HEADER = "X-Notificator-Signature";
/** Заголовок с событием вебхука: incomingMessage · messageStatus · stateChanged · test. */
export const EVENT_HEADER = "X-Notificator-Event";

export interface NotificatorOptions {
  /** Адрес API. По умолчанию https://server.notificator.org. */
  apiUrl?: string;
  /** ID подключения (idInstance) из кабинета. */
  idInstance: number | string;
  /** API-токен подключения из кабинета. */
  apiToken: string;
  /** Таймаут запроса, мс. По умолчанию 30 000. */
  timeoutMs?: number;
  /**
   * Тестовый режим: при `test_rate_limit` подождать `retryAfter` секунд и повторить запрос один раз.
   * По умолчанию выключено — ошибка сразу возвращается вызывающему. `test_daily_limit` и `test_recipients_limit`
   * не повторяются никогда.
   */
  waitOnTestRateLimit?: boolean;
  /** Пауза перед повтором (по умолчанию setTimeout) — подменяется в тестах. */
  sleep?: (ms: number) => Promise<void>;
}

/** Коды ограничений тестового режима (подключение не оплачено). */
export const TEST_MODE_CODES = ["test_recipients_limit", "test_rate_limit", "test_daily_limit"] as const;

/** Дольше этого ожидание при waitOnTestRateLimit не выполняется (интервал тестового режима — 15 с). */
const MAX_WAIT_SECONDS = 60;

/** notAuthorized — номер не привязан; starting — привязан, идёт соединение; authorized — готов отправлять. */
export type StateInstance = "notAuthorized" | "starting" | "authorized";

export interface StateResponse {
  stateInstance: StateInstance;
}

/** qrCode — в message base64 PNG без префикса; alreadyLogged — номер уже привязан; error — повторить через пару секунд. */
export interface QrResponse {
  type: "qrCode" | "alreadyLogged" | "error";
  message: string;
}

export interface LogoutResponse {
  isLogout: boolean;
}

export interface CheckWhatsappResponse {
  existsWhatsapp: boolean;
}

export interface SendMessageResponse {
  idMessage: string;
}

/**
 * Единственный тип ошибки SDK.
 * status — HTTP-статус ответа (0 — ответа не было: неверный номер, сеть, таймаут);
 * code — код ошибки сервера (not_authorized, test_rate_limit, …) или SDK (invalid_phone, network_error, timeout, invalid_response);
 * retryAfter — через сколько секунд повторить (у test_rate_limit, test_daily_limit, instance_create_limit, too_many_requests);
 * recipients — закреплённые номера тестового режима (у test_recipients_limit).
 */
export class NotificatorError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter?: number;
  readonly recipients?: string[];

  constructor(status: number, code: string, message: string, extra?: { retryAfter?: number; recipients?: string[] }) {
    super(message);
    this.name = "NotificatorError";
    this.status = status;
    this.code = code;
    if (extra?.retryAfter !== undefined) this.retryAfter = extra.retryAfter;
    if (extra?.recipients !== undefined) this.recipients = extra.recipients;
  }

  /** Ограничение тестового режима: подключение не оплачено (после оплаты таких ошибок нет). */
  get isTestModeLimit(): boolean {
    return (TEST_MODE_CODES as readonly string[]).includes(this.code);
  }
}

/** Клиент публичного API одного подключения. Токен не попадает в ошибки и в вывод console.log / util.inspect. */
export class Notificator {
  readonly apiUrl: string;
  readonly idInstance: string;
  readonly timeoutMs: number;
  readonly waitOnTestRateLimit: boolean;
  readonly #apiToken: string;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(options: NotificatorOptions) {
    const id = String(options?.idInstance ?? "").trim();
    if (!/^\d+$/.test(id)) {
      throw new NotificatorError(0, "invalid_config", "idInstance must be a number");
    }
    const token = String(options?.apiToken ?? "").trim();
    if (token === "" || /[/?#\s]/.test(token)) {
      throw new NotificatorError(0, "invalid_config", "apiToken is empty or malformed");
    }
    this.apiUrl = (options.apiUrl?.trim() || DEFAULT_API_URL).replace(/\/+$/, "");
    this.idInstance = id;
    this.timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
    this.waitOnTestRateLimit = options.waitOnTestRateLimit === true;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.#apiToken = token;
  }

  /** Состояние номера. Работает без оплаты. */
  async getState(): Promise<StateResponse> {
    return this.#request("GET", "getStateInstance");
  }

  /** QR для привязки номера. Код обновляется примерно каждые 20 секунд — запрашивайте повторно. Работает без оплаты. */
  async getQr(): Promise<QrResponse> {
    return this.#request("GET", "qr");
  }

  /** Отвязать номер от подключения. Работает без оплаты. */
  async logout(): Promise<LogoutResponse> {
    return this.#request("GET", "logout");
  }

  /** Есть ли номер в WhatsApp. Номер — в любом виде: «+996 555 123-456», «996555123456» или chatId «…@c.us». Нужна оплата. */
  async checkWhatsapp(phone: string | number): Promise<CheckWhatsappResponse> {
    return this.#request("POST", "checkWhatsapp", { phoneNumber: Number(toDigits(phone)) });
  }

  /** Отправить текст. Получатель — номер в любом виде или chatId «…@c.us». Текст — 1–20 000 символов. Нужна оплата. */
  async sendMessage(to: string | number, text: string): Promise<SendMessageResponse> {
    if (typeof text !== "string" || text.trim() === "" || [...text].length > 20000) {
      throw new NotificatorError(0, "invalid_request", "text must be 1–20000 characters");
    }
    return this.#request("POST", "sendMessage", { chatId: toChatId(to), message: text });
  }

  async #request<T>(method: "GET" | "POST", name: string, body?: unknown): Promise<T> {
    try {
      return await this.#once<T>(method, name, body);
    } catch (err) {
      // Только test_rate_limit и только если вызывающий попросил: один повтор после паузы.
      if (
        this.waitOnTestRateLimit &&
        err instanceof NotificatorError &&
        err.code === "test_rate_limit" &&
        (err.retryAfter ?? 0) <= MAX_WAIT_SECONDS
      ) {
        await this.#sleep(Math.max(err.retryAfter ?? 1, 1) * 1000);
        return this.#once<T>(method, name, body);
      }
      throw err;
    }
  }

  async #once<T>(method: "GET" | "POST", name: string, body?: unknown): Promise<T> {
    const url = `${this.apiUrl}/waInstance${this.idInstance}/${name}/${encodeURIComponent(this.#apiToken)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        redirect: "error",
      });
    } catch (err) {
      if (controller.signal.aborted) {
        throw new NotificatorError(0, "timeout", `${name}: no response within ${this.timeoutMs} ms`);
      }
      // Текст ошибки сети может содержать адрес запроса — с токеном. Отдаём только безопасное описание.
      throw new NotificatorError(0, "network_error", `${name}: ${this.#redact(describe(err))}`);
    } finally {
      clearTimeout(timer);
    }

    const raw = await res.text().catch(() => "");
    let data: unknown;
    try {
      data = raw === "" ? undefined : JSON.parse(raw);
    } catch {
      data = undefined;
    }
    if (!res.ok) {
      const obj = (data ?? {}) as { code?: unknown; error?: unknown; message?: unknown; retryAfter?: unknown; recipients?: unknown };
      const code = typeof obj.code === "string" ? obj.code : "http_error";
      const msg = typeof obj.error === "string" ? obj.error : typeof obj.message === "string" ? obj.message : `HTTP ${res.status}`;
      const retryAfter = parseRetryAfter(obj.retryAfter, res.headers.get("Retry-After"));
      const recipients = Array.isArray(obj.recipients) ? obj.recipients.filter((r): r is string => typeof r === "string") : undefined;
      throw new NotificatorError(res.status, code, this.#redact(msg), { retryAfter, recipients });
    }
    if (data === undefined || data === null || typeof data !== "object") {
      throw new NotificatorError(res.status, "invalid_response", `${name}: response is not a JSON object`);
    }
    return data as T;
  }

  #redact(s: string): string {
    return s.split(this.#apiToken).join("***").split(encodeURIComponent(this.#apiToken)).join("***");
  }

  toJSON(): Record<string, unknown> {
    return { apiUrl: this.apiUrl, idInstance: this.idInstance, timeoutMs: this.timeoutMs, waitOnTestRateLimit: this.waitOnTestRateLimit, apiToken: "***" };
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `Notificator { apiUrl: '${this.apiUrl}', idInstance: '${this.idInstance}', apiToken: '***' }`;
  }

  toString(): string {
    return `Notificator(${this.apiUrl}, idInstance=${this.idInstance})`;
  }
}

/**
 * Секунды до повтора: поле retryAfter тела, иначе заголовок Retry-After (секунды или HTTP-дата). Нет — undefined.
 */
export function parseRetryAfter(fromBody: unknown, header: string | null, now: number = Date.now()): number | undefined {
  if (typeof fromBody === "number" && Number.isFinite(fromBody) && fromBody >= 0) {
    return Math.ceil(fromBody);
  }
  const h = header?.trim();
  if (!h) return undefined;
  if (/^\d+$/.test(h)) return Number(h);
  const at = Date.parse(h);
  return Number.isNaN(at) ? undefined : Math.max(Math.ceil((at - now) / 1000), 0);
}

function describe(err: unknown): string {
  const e = err as { message?: unknown; cause?: { code?: unknown } } | undefined;
  const code = typeof e?.cause?.code === "string" ? e.cause.code : "";
  const msg = typeof e?.message === "string" ? e.message : "request failed";
  return code ? `${msg} (${code})` : msg;
}

/**
 * Номер в формате сервера — только цифры (8–15). Принимает «+996 555 123-456», «(996) 555-123-456», «996555123456»,
 * число или chatId «996555123456@c.us». Иначе — NotificatorError с кодом invalid_phone (до запроса).
 */
export function toDigits(phone: string | number): string {
  let s = typeof phone === "number" ? (Number.isSafeInteger(phone) ? String(phone) : "") : String(phone ?? "").trim();
  if (s.endsWith("@c.us")) {
    s = s.slice(0, -"@c.us".length);
  }
  if (!/^[0-9+\s()-]+$/.test(s)) {
    throw new NotificatorError(0, "invalid_phone", "phone number must be 8–15 digits");
  }
  const digits = s.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) {
    throw new NotificatorError(0, "invalid_phone", "phone number must be 8–15 digits");
  }
  return digits;
}

/** chatId личного чата: «996555123456@c.us». Другой готовый адрес с «@» передаётся серверу как есть. */
export function toChatId(to: string | number): string {
  const s = typeof to === "string" ? to.trim() : to;
  if (typeof s === "string" && s.includes("@") && !s.endsWith("@c.us")) {
    return s;
  }
  return `${toDigits(s)}@c.us`;
}

/**
 * Проверка подписи вебхука. rawBody — тело запроса как пришло (байты или строка, до JSON.parse);
 * signatureHeader — значение X-Notificator-Signature; secret — webhookSecret из кабинета.
 * Сравнение за постоянное время. Пустая или неверная подпись — false.
 */
export function verifyWebhook(rawBody: string | Uint8Array, signatureHeader: string | null | undefined, secret: string): boolean {
  if (!secret || typeof signatureHeader !== "string") {
    return false;
  }
  const header = signatureHeader.trim();
  if (!header.toLowerCase().startsWith("sha256=")) {
    return false;
  }
  const got = Buffer.from(header.slice("sha256=".length).toLowerCase(), "utf8");
  const want = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"), "utf8");
  return got.length === want.length && timingSafeEqual(got, want);
}

// ---- Вебхуки ----

export interface InstanceData {
  idInstance: number;
  /** Номер подключения: «996555000111@c.us». */
  wid: string;
  typeInstance: "whatsapp";
}

interface WebhookBase {
  instanceData: InstanceData;
  /** Unix-время, секунды. */
  timestamp: number;
}

export type MessageData =
  | { typeMessage: "textMessage"; textMessageData: { textMessage: string } }
  | { typeMessage: "extendedTextMessage"; extendedTextMessageData: { text: string } }
  | {
      typeMessage:
        | "imageMessage"
        | "videoMessage"
        | "documentMessage"
        | "audioMessage"
        | "stickerMessage"
        | "locationMessage"
        | "contactMessage"
        | "reactionMessage"
        | "unknownMessage";
      caption?: string;
    };

export interface IncomingMessageWebhook extends WebhookBase {
  typeWebhook: "incomingMessageReceived";
  idMessage: string;
  senderData: { chatId: string; sender: string; senderName: string };
  messageData: MessageData;
}

export interface OutgoingMessageStatusWebhook extends WebhookBase {
  typeWebhook: "outgoingMessageStatus";
  idMessage: string;
  chatId: string;
  status: "delivered" | "read";
}

export interface StateInstanceChangedWebhook extends WebhookBase {
  typeWebhook: "stateInstanceChanged";
  stateInstance: StateInstance;
}

/** Проверочный вебхук (кнопка «Проверить вебхук» в кабинете). */
export interface TestWebhook extends WebhookBase {
  typeWebhook: "test";
}

export type Webhook = IncomingMessageWebhook | OutgoingMessageStatusWebhook | StateInstanceChangedWebhook | TestWebhook;
