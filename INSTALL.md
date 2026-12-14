# Установка `gap-analyst-v5`

Бандл даёт окно **«Системы для GAP-анализа»**, инструмент `gap_targets` и пресет
**«GAP аналитик v5»** со скиллом `tz-coverage-table`.

## Важно: нужен `csdd-analyst-v7`

Пути к коду GAP-контур получает инструментом `csdd_repositories_prepare` из бандла
**`csdd-analyst-v7`**. Карточки репозиториев ведутся только на его вкладке
«Настройка репозиториев СберТройки», поэтому без него GAP-прогон не начнётся — верно
и технически, и по смыслу.

Отсюда правило:

* хочешь только GAP → поставь **оба** бандла, начиная с `csdd-analyst-v7`;
* порядок не важен: если сначала поставить GAP, он встанет и будет виден, а после
  установки `csdd-analyst-v7` заработает без переустановки (проверка зависимости идёт
  при вызове `gap_targets`, а не при старте);
* если GAP уже стоит, а CSDD поставили позже — перезапускать ничего не нужно.

## Промпт для агента (короткий)

```text
Установи бандл DeepSeek Harness из этого репозитория:
https://github.com/hubabuba2703/gap-analyst-v5

Он требует бандл csdd-analyst-v7 (вкладка «Настройка репозиториев» и инструмент
csdd_repositories_prepare). Сделай ровно это:

1) plugin_manager, action=install_bundle,
   target=https://github.com/hubabuba2703/gap-analyst-v5/archive/refs/tags/v5.0.1.tar.gz
   (если в системе есть git — можно target=github:hubabuba2703/gap-analyst-v5#v5.0.1).
2) Проверь, что csdd-analyst-v7 установлен (list_bundles). Если нет — выполни
   plugin_manager install_bundle с target
   https://github.com/hubabuba2703/csdd-analyst-v7/archive/refs/tags/v7.0.1.tar.gz
   и дождись enabled=true.
3) plugin_manager, action=list_bundles: dsh-gap-analyst-v5 enabled=true, installed=true,
   version=5.0.1, в rows — gap-analyst-targets и preset-gap-analyst-v5.
4) cordis_inspect_query, platform=host, provider=Config, method=listConfigs,
   input={"name": "@deepseek-ai/dsh-agent-preset"}: должна быть запись
   include:preset-gap-analyst-v5 со status="schema" (не "error").
5) Скажи мне, что установлено, и напомни: пресет появится в НОВОМ чате, страницу надо
   перезагрузить; системы задаются кнопкой над полем ввода, репозитории — во вкладке
   «Настройка репозиториев СберТройки».
Если инструмент вернул incompatible-version, already-installed или другую ошибку —
остановись и покажи её целиком, ничего не переустанавливая наугад.
```

## Проверка после установки

1. `list_bundles`: `dsh-gap-analyst-v5` `enabled: true`, `installed: true`;
   `dsh-csdd-analyst-v7` тоже стоит (иначе GAP не заработает).
2. `Config.listConfigs` по `@deepseek-ai/dsh-agent-preset`: `preset-gap-analyst-v5`
   со `status: schema`.
3. Новый чат → пресет «GAP аналитик v5» → над полем ввода появился чип
   «Системы для GAP-анализа».
4. Задать две системы с репозиториями → в прогоне `gap_targets` вернёт `problems: []`.

## Частые ответы инструмента

| Ответ | Что значит |
|---|---|
| `application: applied` | установлено и уже работает |
| `already-installed` | пакет уже стоит; для обновления сначала `remove_bundle` |
| `not-bundle` | по ссылке скачался не бандл (проверьте тег/архив) |
| предупреждение pnpm «peer dependency dsh-csdd-analyst-v7» | ожидаемо: бандл намеренно не тянет второй пакет автоматически, порядок установки описан выше |
| `gap_targets` вернул проблему `dsh-csdd-analyst-v7` | CSDD-бандл не установлен или выключен: поставьте/включите его и повторите |

## Обновление

Текущая версия — `v5.0.1` (тег `v5.0.0` остаётся неизменным). Обновление:
`remove_bundle` → `install_bundle` с новым тегом; выбор систем по сессиям хранится в
`DSH_HOME/gap-targets.json` и не теряется.
