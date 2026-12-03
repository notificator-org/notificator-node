# Публикация в npm

Для владельца. Пакет — `notificator-sdk`, репозиторий — `github.com/notificator-org/notificator-node`.

## Первый раз
1. Аккаунт на https://www.npmjs.com (почта `api.notificator@gmail.com`), включить двухфакторную защиту.
2. В папке проекта:
   ```bash
   npm login                    # вход через браузер
   npm whoami                   # ваш логин
   npm ci                       # инструменты сборки (typescript)
   npm test                     # сборка и тесты
   npm pack --dry-run           # в пакете только dist/, README.md, LICENSE, package.json
   npm publish --access public  # перед публикацией сам соберёт и прогонит тесты
   ```
3. Проверка: https://www.npmjs.com/package/notificator-sdk и в чистой папке `npm install notificator-sdk`.

## Новая версия
```bash
npm version patch        # 0.1.0 → 0.1.1, сам делает коммит и тег v0.1.1
git push --follow-tags
npm publish
```
Выпущенную версию изменить нельзя — только выпустить следующую.
