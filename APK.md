# APK «Танковый улей»

Готовый файл: **`tank-hive.apk`** — 0.15 МБ, подписан, работает офлайн.

| Параметр | Значение |
|---|---|
| Пакет | `com.tankhive.game` |
| Версия | 15.0-apk (versionCode 15) |
| Минимальный Android | 5.0 (API 21) |
| Целевой Android | 15 (API 35) |
| Ориентация | альбомная (sensorLandscape) |
| Интернет | **не нужен** — игра целиком внутри APK |
| Разрешения | только `WAKE_LOCK` (экран не гаснет) |

## Как установить на телефон

**Способ 1 — перекинуть файл (проще всего):**

1. Скопируйте `tank-hive.apk` на телефон (кабель, Telegram «Избранное», облако, почта).
2. Откройте файл в проводнике телефона.
3. Android спросит разрешение «Устанавливать из этого источника» — разрешите.
4. Нажмите «Установить».

**Способ 2 — по кабелю через ADB:**

```powershell
C:\apkwork\tools\android-sdk\platform-tools\adb.exe install -r C:\Users\Первый\Documents\Танковый Улей\tank-hive.apk
```

**Способ 3 — прямо с телефона по ссылке:** файл лежит в репозитории на GitHub,
можно открыть `https://github.com/govmail50/tank-hive/raw/main/tank-hive.apk`
в браузере телефона и скачать.

## Что внутри

Игра — это HTML/CSS/JS, упакованные в `assets/www` и открываемые в WebView.
Java-обёртка (`MainActivity`) делает четыре вещи:

- включает полный экран и блокирует альбомную ориентацию;
- не даёт экрану гаснуть во время партии (`FLAG_KEEP_SCREEN_ON`);
- отдаёт касания прямо в canvas — джойстик и кнопки работают как в браузере;
- кнопка «Назад» сначала ставит паузу, и только второе нажатие закрывает игру.

Интернет не запрашивается: в коде игры нет ни `fetch`, ни `XMLHttpRequest`,
ни внешних ссылок.

## Что проверено

Игра запущена из `file:///android_asset/www/index.html` — ровно так её
открывает WebView — в эмуляции телефона 915×412 с тач-событиями:

- `TH.BUILD` = 15, предупреждения об устаревшей сборке нет;
- `localStorage` работает, выбранная раса сохраняется между запусками;
- тач-режим включается сам, джойстик двигает танк (480 → 577 по X);
- canvas рисуется (не чёрный экран);
- полный прогон 30 волн всеми тремя расами: Amaruk 25.8 мин, Lumenkai 19.4, Ante'Sur 20.2 — все победы, 0 ошибок в консоли.

Подпись проверена: `apksigner verify` — схемы v1, v2, v3.

## Пересобрать после правок игры

```powershell
# 1. Скопировать свежие файлы игры в assets
$src='C:\Users\Первый\Documents\deepseek-harness\default-workspace\tank-hive'
$dst='C:\apkwork\work\tankhive\app\src\main\assets\www'
Remove-Item "$dst\js" -Recurse -Force
Copy-Item "$src\js" $dst -Recurse
Copy-Item "$src\index.html","$src\style.css","$src\favicon.svg" $dst

# 2. Собрать
cd C:\apkwork\work\tankhive
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-apk.ps1
```

Скрипт делает всё сам: `aapt2 compile` → `aapt2 link` → `javac` → `d8` →
`zipalign` → `apksigner sign` → `apksigner verify`. Gradle не нужен.

## Подпись

Подписано отладочным ключом `C:\apkwork\tools\keystore\debug.keystore`
(alias `apkdebug`, пароль `android`). Для публикации в Google Play нужен
свой релизный ключ — иначе Play отклонит сборку.

**Важно:** при обновлении версии подпись должна остаться той же, иначе
Android не даст установить APK поверх старого — придётся удалять приложение.

## Исходники сборки

Проект лежит в `C:\apkwork\work\tankhive`:

```
app\src\main\
  AndroidManifest.xml          манифест: пакет, ориентация, разрешения
  java\com\tankhive\game\
    MainActivity.java          WebView-обёртка
  res\values\                  строки и тема
  res\mipmap-*\ic_launcher.png иконки 48–192 px
  assets\www\                  сама игра (index.html, style.css, js\)
build-apk.ps1                  скрипт сборки
tank-hive.apk                  результат
```

## Ограничения

- **Звук** в WebView стартует после первого касания — это ограничение Android,
  не баг. Игра инициализирует аудио по нажатию «Запустить».
- **Полноэкранный режим** на телефонах с вырезом в экране может оставлять
  чёрную полосу сбоку — лечится настройкой «Растянуть на весь экран»
  в настройках телефона для этого приложения.
- **Геймпад** не поддерживается — управление только сенсорное.
- Игра не ставится на устройства без тачскрина (`uses-feature touchscreen required`).
