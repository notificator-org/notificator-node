# Публикация в npm

Для владельца. Пакет `notificator-sdk`. Публикует GitHub Actions ([publish.yml](.github/workflows/publish.yml)) по тегу `v*`,
без токенов (Trusted Publishing). Обычный push ничего не публикует.

**Тег `v1.0.0` ставить только после того, как сервер с Telegram выложен на прод:** до этого `checkAccount` на проде отвечает 404.

## Один раз

npmjs.com → пакет `notificator-sdk` → **Settings** → **Trusted publishing** → GitHub Actions:

| Поле | Значение |
|---|---|
| Organization or user | `notificator-org` |
| Repository | `notificator-node` |
| Workflow filename | `publish.yml` |
| Environment name | `npm` |
| Allowed actions | включить **`npm publish`** (по умолчанию разрешён только `npm stage publish` — с ним запуск упадёт) |

- Заполнять **прямо перед первым тегом**: если за 2 дня не было успешной публикации, настройка сгорает и её заводят заново.
- npm не проверяет поля при сохранении — опечатка всплывёт только при публикации (обычно `ENEEDAUTH`).
- Репозиторий должен быть публичным. Изменить настройку нельзя: только удалить и создать новую.
- После первой удачной публикации: Settings → Publishing access → «Require two-factor authentication and disallow tokens».

## Каждая версия

1. Поднять версию в `package.json` и `package-lock.json` (`npm version X.Y.Z --no-git-tag-version` меняет оба) и добавить раздел `## X.Y.Z` в `CHANGELOG.md`. Для 1.0.0 это уже сделано.
2. Закоммитить и отправить ветку, дождаться зелёного запуска **test** на вкладке Actions:
   ```bash
   git add -A && git commit -m "X.Y.Z"
   git push
   ```
3. Поставить тег — дальше всё делает GitHub:
   ```bash
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

4. Проверка: `npm view notificator-sdk version`.

Если запуск **publish** упал и в реестре версии нет: при сбое сети — «Re-run failed jobs»; при ошибке в коде или версии —
удалить тег (`git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z`), исправить и поставить заново.
Выпущенную версию изменить нельзя — только выпустить следующую.

## Запасной способ: вручную

```bash
npm login
npm ci && npm test && npm pack --dry-run
npm publish --access public
```

## Страница репозитория на GitHub

«About» → шестерёнка. **Description:** `Notificator SDK for Node.js — send WhatsApp and Telegram messages via HTTP API, verify webhooks`,
**Website:** `https://notificator.org/developers/sdk/`,
**Topics:** `nodejs`, `whatsapp`, `whatsapp-api`, `telegram`, `messaging`, `notifications`, `webhooks`, `sdk`, `kyrgyzstan`.
