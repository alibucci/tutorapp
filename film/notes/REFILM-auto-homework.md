# Пересъёмка после автоотправки домашки

Записано 18 ноября 2026. Делать позже, когда дойдут руки.

## Что изменилось в приложении

Коммит `d263308` в tutorApp, выложен на aloudli.com 18 ноября (сборка `20261117T213947Z`).

- После разбора урока сервер сам пишет summary, собирает игры и **отправляет их ученику**. Кнопок «Build games» и первой «Send to …» больше нет.
- Доп. домашка («Make homework») собирается и уходит сразу.
- Первая заметка о новом ученике: игры собираются и уходят сами.
- Групповые уроки: каждому ребёнку после разделения группы.
- Bible stories идут цепочкой: первая история уходит при включении модуля, каждая следующая — когда ученик закончил предыдущую.
- У тьютора остались:
  - «Build different ones», пока ребёнок не начал;
  - «Take back»: после неё домашка ждёт, пока тьютор сам нажмёт «Send»;
  - подсказка для ребёнка, превью, «Let … do it again».
- На панели урока, пока идёт работа, тег «On its way» и строка «Building games from Alex's mistakes… They go to Alex by themselves». После отправки подсказка «Sent by itself…».
- **Уроки, созданные до 18 ноября 02:00 (UTC+5), работают по-старому**, с кнопкой «Send». Это касается и демо-аккаунта: Alex «Past tense», Mia «First look» и другие старые уроки. **Новые кадры снимать только на новых уроках**, иначе в кадре будет старый интерфейс.
- Отдельно, коммит `1e4f257`: у взрослых (Sam) на главном экране больше нет задачи «Message Sam's parent».

## Фильмы how-to (страница /help)

| Глава | Что в кадре сейчас | Что нужно |
|---|---|---|
| **C7** Build the homework | клик «Build games from Alex's mistakes», ожидание, правка подсказки, превью | Показать, что игры уже собраны и ушли (тег «Sent · waiting»), превью и «Build different ones» как исправление. Новый голос C7. |
| **C8** Send and see results | клик «Send to Alex» | Убрать клик. Новый голос C8. Результаты ученика оставить. |
| **C11** Your home screen | «3 things need you», «Send Mia their homework», «Message Sam's parent» | Переснять главный экран. |
| **A3** Extra homework | «Make homework», превью, «Send to Alex» | После «Make homework» домашка уже отправлена: убрать «Send». Новый голос A3. |
| **A8** Manage homework | «Build different ones», затем «Send to Mia», «Take back» | «Build different ones» до начала, «Take back», после неё «Send». Новый голос A8. |
| **A13** First note | клик «Build games» | Игры собираются сами. Голос A13 подходит. |
| A1 Group lessons, A2 Wrong student | посмотреть, нет ли в кадре ручной отправки | Скорее всего, менять не нужно. |

Сейчас на сайте лежат `help-core-v3.mp4` и `help-aN-v1.mp4`. У файлов годовой кэш, поэтому новые версии выкладывать **под новыми именами** (`help-core-v4.mp4`, `help-a3-v2.mp4` и т. д.) и поменять ссылки в `tutorApp/src/lib/help.ts`: строка с `help-core-v3` и функция `film()`. Тексты шагов в `help.ts` уже обновлены под новую логику. Если фильм сменит длину, проверить времена глав `at:`.

### Голос: черновики новых строк (по образцу VOICE-LINES.txt)

- **C7:** Then the homework builds itself from today's mistakes, in a look made for this student, and goes to them. Preview it, change the tip, or build different ones before they start.
- **C8:** You don't have to send it. When Alex has finished, you see how it went, game by game, and every answer.
- **A3:** Want extra practice on something specific? Describe it in your own words, like adding and taking away up to twenty. Aloudlee builds the games in the student's own look and sends them straight away.
- **A8:** Not happy with the games? Build different ones before they start. Want to hold it back? Take it back, and it waits until you send it. And if you want a second go, let Alex do it again.
- C11 и A13 можно оставить как есть.

## Демо-ролик 85 с (`out/demo/aloudli-demo-85s-v2.mp4`)

- **Сцена 7:** в кадре клики «Build games…», «Preview» и «Send to Alex». Голос D7 «You preview it, change what you like, and send» больше неточен. Вариант строки: *Then it builds the homework from today's mistakes, in a world they love, and sends it. You can still look, and change it before they start.* Кадры собрать заново: игры уже готовы, тег «Sent · waiting», превью. Клик «Send» убрать.
- **Сцены 1 и 9:** снимок дашборда `public/stills/demo/home.png` устарел («3 things need you», «Message Sam's parent»). Переснять главный экран только на чтение. Для сцены 9 кадрировать только блок «What the children have been doing».
- Тексты для записи положить в `notes/demo/VOICE-LINES.txt`, после записи запустить `node capture/demo-vo.mjs`.

## Съёмочные скрипты, которые жмут старые кнопки

- `capture/h20-c5c7c10-review.mjs`: клик «Build games» (C7).
- `capture/h30-c8c9c11-send-play-results.mjs`: клик «Send to Alex» (C8).
- `capture/a-takes.mjs`:
  - A3: «Make homework», потом «Send to Alex»;
  - A8: «Send to Mia»;
  - A13c: «Build games».
- `capture/40-take-scene7-homework.mjs`: старая съёмка сцены 7 для POC.

В новых версиях вместо кликов ждать, пока появится тег «Sent · waiting» (в среднем 1–2 минуты после сохранения разбора). Нужный урок создавать заново, после 18 ноября.

## Что учесть на демо-аккаунте

- Новый урок Alex после разбора **сам уйдёт Alex**. Это и нужно для кадра, но строка о сдаче на дашборде и письмо появятся только после прохождения (`capture/d-email-play.mjs`).
- Любые изменения данных на сервере сначала согласовать с пользователем: бэкапы прошлых чисток лежат в `/opt/tutorapp/backups/`.
