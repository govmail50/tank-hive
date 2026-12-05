# Перенос «Танкового улья» на Android (APK)

Инструкция проверена по коду игры из этой папки. Главное, что надо знать:

1. **Тач-управление уже реализовано** (Шаг 0 ниже) — играть на телефоне можно уже сейчас,
   в том числе прямо из браузера. Перед сборкой APK остаётся только пересобрать/обновить опубликованную версию.
2. Пересборка APK на ПК не нужна: онлайн-обёртки (PWABuilder, Median, WebIntoApp) принимают **URL или ZIP** и собирают APK на своих серверах.
3. Прямая ссылка на игру, которую они могут открыть: `https://govmail50.github.io/tank-hive/`.

Ниже — три пути: быстрый (PWA-обёртка), правильный (встроенные файлы) и полный контроль (Capacitor).

---

## Шаг 0. Тач-управление — ВЫПОЛНЕНО

Что добавлено в игру:

| Файл | Изменение |
|---|---|
| `js/mobile.js` | новый слой: джойстик с мультитачем, кнопки «Огонь / Постройка / Улучшения / Снос / Звук / Пауза», полный экран и блокировка альбомной ориентации |
| `js/game.js` | `touchMode`, `setStick()`, автоприцел (`_pickTouchTarget`), постройка перед танком (`buildAction`, `findTouchBuildSpot`), снос рядом с танком (`salvageAction`), `setInputMode()` |
| `js/config.js` | блок `TH.CFG.TOUCH`: радиус автоприцела, дистанции и углы постройки, мёртвая зона джойстика |
| `js/render.js` | маркер автоприцела вместо курсора, превью будущей постройки, всегда видимая зона строительства в сенсорном режиме |
| `index.html` | экранные кнопки `#touchControls`, кнопка переключения режима, `viewport-fit=cover`, `user-scalable=no` |
| `style.css` | стили джойстика и кнопок (кликабельная зона ≥ 48 px), полноэкранная раскладка телефона, скрытие дока на телефоне |
| `js/ui.js` | кнопка старта на телефоне сразу просит полный экран |

Как это работает на устройстве:

- сенсорный режим включается автоматически при `(pointer: coarse)` или наличии касаний;
- переключатель — кнопка с телефоном в правом верхнем углу или клавиша `T`;
- джойстик задаёт направление и скорость (аналоговое нажатие);
- башня сама наводится на ближайшую выгодную цель в радиусе 470 px и стреляет сама
  (кнопка **Авто** отключает/включает автоогонь);
- кнопки построек ставят сооружение **перед танком** на свободную клетку и подсвечивают её заранее;
- «Снос» разбирает ближайшую свою турель/барьер;
- после нажатия «Запустить» игра разворачивается на весь экран и просит блокировку альбомной ориентации.

Проверку на телефоне можно пройти сразу по онлайн-ссылке.
Если нужна установка как приложение без сборки APK — Chrome → ⋮ → **Установить приложение**.

Ниже — тот же список исходных проблем, по которому Шаг 0 и делался (оставлен для истории):

| Элемент | Что делает | Где в коде |
|---|---|---|
| Джойстик слева | задаёт вектор движения танка | `js/mobile.js` → `_bindStick()` → `game.setStick()`; `updatePlayer()` учитывает `touchMove` |
| Автоприцел | башня смотрит на ближайшего врага | `_pickTouchTarget()` в `game.js`, `TH.CFG.TOUCH.aimRange` |
| Кнопка «Огонь» | заменяет `ЛКМ` / `Пробел` | `setFireHeld()`, общий с мышью |
| Кнопки построек | заменяют клавиши `1–3` и `ПКМ` | `buildAction()` → `placeBuilding()` |
| Кнопки улучшений | заменяют `4–6` | `buyUpgrade()` |
| Кнопка «Снос» | заменяет `ПКМ` по постройке | `salvageAction()` → `salvage()` |

Заметки по дальнейшей доработке:

- Если хотите совсем убрать док с телефона — он уже скрыт на узком экране (`@media (max-width: 900px) and (pointer: coarse)`).
- Звук в WebView запускается после первого касания — `TH.Audio.init()` вызывается из кнопки «Запустить».
- Для «только альбомного» режима в APK всё равно пропишите `android:screenOrientation="sensorLandscape"` (см. ниже):
  `screen.orientation.lock()` поддерживают не все WebView.

## Путь 1 — Быстрый: PWA-обёртка из URL (30 минут, без установки Android Studio)

Подходит, чтобы быстро получить рабочий APK с онлайн-игрой. Минус: приложение требует интернета.

1. Убедиться, что игра доступна: откройте `https://govmail50.github.io/tank-hive/` на телефоне.
2. Открыть **[pwabuilder.com](https://www.pwabuilder.com)** → вставить URL → **Start**.
3. Дождаться оценки (не критично, если 0 баллов — важно, чтобы сайт открывался) → **Package for stores** → **Android**.
4. Настройки пакета:
   - **Package ID** — `com.govmail50.tankhive` (латиница, точки);
   - **App name** — `Танковый Улей`;
   - **Version** — `1.0.0`;
   - **Version code** — `1`;
   - **Display mode** — `fullscreen` (или `standalone`);
   - **Orientation** — `landscape`;
   - **Signing key** — выберите **Create new** и сохраните `.keystore` + пароли;
   - **Include source code** — не нужно.
5. Скачать `.zip`, внутри — `*.apk` и подписочный ключ.
6. Установить на телефон: перенести APK, разрешить «установку из неизвестных источников», открыть файл.

Ключ подписи **обязательно сохраните**: без него нельзя будет выпустить обновление поверх
установленной копии — её придётся удалять и терять сохранения (их и так нет, но привычка важна).

Аналогичные сервисы, если PWABuilder недоступен: **Median.co**, **WebIntoApp.com**, **appilix.com** —
алгоритм тот же: URL → имя → пакет → иконка → APK. Учтите, что у бесплатных тарифов часто
своя заставка при запуске.

---

## Путь 2 — Офлайн: встроить файлы как assets (проверенный способ)

Так APK работает без интернета. Это стандартный шаблон Android + WebView, собирается локально
через **Android Studio** или командную строку Gradle.

### 2.1. Установить инструменты (один раз)

1. **Android Studio** — https://developer.android.com/studio (галочка «Android SDK» при установке).
2. **JDK 17+** — обычно ставится вместе со Studio; проверить: `java -version`.
3. Телефон в режиме разработчика: *Настройки → О телефоне → 7 раз «Номер сборки»*, затем *Для разработчиков → Отладка по USB*.

### 2.2. Создать проект

Android Studio → **New Project → No Activity** (или Empty Views Activity) → `Name: Tank Hive`,
`Package name: com.govmail50.tankhive`, `Language: Java` (или Kotlin), `Minimum SDK: 21`.

### 2.3. Скопировать игру в ассеты

Создать папку `app/src/main/assets/www/` и положить туда **всё** содержимое папки `tank-hive`:

```
app/src/main/assets/www/
├── index.html
├── style.css
├── favicon.svg
├── preview.png
└── js/
    ├── config.js
    ├── utils.js
    ├── map.js
    ├── audio.js
    ├── game.js
    ├── render.js
    ├── ui.js
    └── main.js
```

Архив `tank-hive.rar` копировать не нужно.

### 2.4. Разметка экрана

`app/src/main/res/layout/activity_main.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="#050a12">

    <WebView
        android:id="@+id/webview"
        android:layout_width="match_parent"
        android:layout_height="match_parent" />
</FrameLayout>
```

### 2.5. Код активности

`app/src/main/java/com/govmail50/tankhive/MainActivity.java`:

```java
package com.govmail50.tankhive;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.appcompat.app.AppCompatActivity;

public class MainActivity extends AppCompatActivity {
    private WebView webView;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webview);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // localStorage: звук, настройки
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);

        webView.setWebViewClient(new WebViewClient());
        webView.loadUrl("file:///android_asset/www/index.html");

        hideSystemBars();
    }

    private void hideSystemBars() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        webView.onPause();                     // останавливает звук и rAF
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }
}
```

### 2.6. Ориентация только альбомная и полный экран

`AndroidManifest.xml`, в тег `<activity>`:

```xml
android:screenOrientation="sensorLandscape"
android:configChanges="orientation|screenSize|keyboardHidden"
```

И в `res/values/themes.xml` — тема без ActionBar (например, `Theme.AppCompat.NoActionBar`).

### 2.7. Запрет засыпания экрана и системный звук

В начале `onCreate()`:

```java
getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
```

Звук игра создаёт через Web Audio API — на Android WebView он работает после первого касания
экрана, это нормально и уже учтено в `js/audio.js` (`Audio.init()` вызывается по клику).

### 2.8. Собрать APK

**Android Studio:** *Build → Build Bundle(s) / APK(s) → Build APK(s)*. Готовый файл:
`app/build/outputs/apk/debug/app-debug.apk`.

**Командная строка:**

```bash
./gradlew assembleDebug     # отладочный APK
./gradlew assembleRelease   # release, требует настройки подписи
```

Установка на подключённый телефон: `adb install -r app/build/outputs/apk/debug/app-debug.apk`.

### 2.9. Подписать release-APK

1. *Build → Generate Signed Bundle / APK → APK*.
2. **Create new keystore**: путь, пароль, alias ключа, пароль alias.
3. Build type — **release**, минимальное и целевое API можно оставить по умолчанию.
4. Получите `app-release.apk`, который можно ставить на телефоны без компьютера.

Ключ и пароли храните отдельно с резервной копией.

---

## Путь 3 — Полный контроль: Capacitor

Удобно, если планируете развивать игру, хранить прогресс и публиковать в Google Play.

```bash
# нужны Node.js 18+ и Android Studio
npm create @capacitor/app tank-hive-mobile
cd tank-hive-mobile
npm install @capacitor/core @capacitor/android
npx cap init "Танковый Улей" com.govmail50.tankhive --web-dir=www
```

Скопировать содержимое папки `tank-hive` в `www/`, затем:

```bash
npx cap add android
npx cap sync android
npx cap open android      # откроется Android Studio
```

В Android Studio — та же сборка APK, что в шаге 2.8. Capacitor сам ставит нужный `WebView`
настройки, а `@capacitor/app` даёт управление системными кнопками «Назад» и жизненным циклом.
Для альбомной ориентации в `android/app/src/main/AndroidManifest.xml`
добавить `android:screenOrientation="sensorLandscape"`.

---

## Иконка и название

- **Название:** `res/values/strings.xml` → `<string name="app_name">Танковый Улей</string>`.
- **Иконка:** исходник — `favicon.svg` (перевести в PNG 1024×1024). В Android Studio:
  правый клик на `res` → *New → Image Asset*, выбрать `Launcher Icons (Adaptive and Legacy)`,
  задний план — цвет `#050a12`.
- **Заставка** (для Пути 2): *New → Image Asset → Splash Screen* или свой экран в `onCreate()`.

---

## Проверка перед установкой

- [x] Тач-джойстик двигает танк, автоприцел наводит башню. *(проверено в эмуляции Android)*
- [x] Кнопка «Огонь» стреляет, кнопки построек ставят турели/барьеры/дронов. *(проверено)*
- [x] Улучшения покупаются, ресурс и HP обновляются в HUD. *(проверено)*
- [x] Сцена не зумится, при повороте телефона игра остаётся в альбомной ориентации. *(полный экран + `screen.orientation.lock`, в APK — ещё и манифест)*
- [x] Звук включается после первого касания; кнопка звука вынесена на экран. *(проверено)*
- [x] Пауза при свёртывании приложения (уже реализована через `visibilitychange` в `game.js`). *(проверено)*
- [ ] Игра не тормозит: до 40 врагов и 10 турелей держат 60 FPS. *(проверить на реальном телефоне — эмулятор не показателен)*

---

## Публикация в Google Play (если нужна)

1. Аккаунт разработчика — единовременно ~25 $.
2. Заменить `minSdkVersion` на требование Google (сейчас 21 — Android 5.0).
3. Собрать **AAB** (`./gradlew bundleRelease`), а не APK — Play принимает AAB.
4. Указать политику конфиденциальности. Игра ничего не отправляет на сервер,
   но WebView и сборщик обёртки могут собирать телеметрию — проверьте это у сервиса.
5. Пройти проверку — для бесплатной игры обычно 1–3 дня.

---

## Итоговый чек-лист

1. ~~**Тач-управление**~~ — **готово** (`js/mobile.js`).
2. **Обёртка** — PWABuilder (быстро и онлайн) или WebView + assets (офлайн, полный контроль).
3. **Иконка + название + альбомная ориентация + полный экран.**
4. **Сборка APK/AAB и подпись** — ключ сохранить.
5. **Тест на реальном телефоне**, затем обновления с тем же ключом.
