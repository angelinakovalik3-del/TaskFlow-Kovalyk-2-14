
# TaskFlow REST API

## Призначення

Навчальний REST API для PWA-застосунку TaskFlow.

Технології: JavaScript, Cloudflare Workers, Wrangler, HTTP, JSON.

Локальна адреса:
http://127.0.0.1:8787

API працює з трьома демонстраційними завданнями.
Дані не зберігаються у серверній базі даних.

## 1. Перевірка сервера

GET /api/health

Успішна відповідь: HTTP 200

```json
{
  "status": "ok",
  "service": "taskflow-api"
}
```

## 2. Отримання завдань

GET /api/tasks

Параметри:
- status: todo, progress, done
- priority: low, medium, high
- q: пошук за назвою та описом
- limit: максимальна кількість записів
- offset: кількість пропущених записів

Приклад:
GET /api/tasks?status=done

Відповідь: HTTP 200

```json
{
  "data": [
    {
      "id": 1,
      "title": "Підготувати макет інтерфейсу",
      "description": "Перевірити компоненти Framework7",
      "status": "done",
      "priority": "medium"
    }
  ],
  "total": 1
}
```

Помилка HTTP 422 повертається при неправильному
status, priority, limit або offset.

## 3. Отримання одного завдання

GET /api/tasks/1

Відповідь: HTTP 200

```json
{
  "data": {
    "id": 1,
    "title": "Підготувати макет інтерфейсу",
    "description": "Перевірити компоненти Framework7",
    "status": "done",
    "priority": "medium"
  }
}
```

Якщо завдання не існує, сервер повертає HTTP 404.

## 4. Перевірка нового завдання

POST /api/tasks/validate

Content-Type: application/json

Приклад запиту:

```json
{
  "title": "Перевірити HTTP API",
  "description": "Тест серверної валідації",
  "status": "todo",
  "priority": "high"
}
```

Успішна відповідь: HTTP 200

```json
{
  "valid": true,
  "normalized": {
    "title": "Перевірити HTTP API",
    "description": "Тест серверної валідації",
    "status": "todo",
    "priority": "high"
  },
  "message": "Дані перевірено. Збереження до D1 буде в роботі № 10."
}
```

Правила перевірки:
- title: 1–120 символів
- description: до 500 символів
- status: todo, progress, done
- priority: low, medium, high

Помилки:
- 400 — некоректний JSON
- 422 — дані не пройшли валідацію
- 405 — недозволений HTTP-метод

Запит не створює запису в базі даних.

## 5. Статистика

GET /api/stats

Успішна відповідь: HTTP 200

```json
{
  "total": 3,
  "todo": 1,
  "progress": 1,
  "done": 1
}
```

## 6. CORS

Дозволені джерела:
- http://localhost:5173
- http://127.0.0.1:5173

Дозволені методи:
GET, POST, OPTIONS

OPTIONS повертає HTTP 204 для дозволеного origin.

## 7. Загальні HTTP-помилки

| Код | Значення |
|-----|----------|
| 200 | Успішний запит |
| 204 | Успішний OPTIONS без тіла |
| 400 | Некоректний JSON |
| 404 | Ресурс не знайдено |
| 405 | Метод не підтримується |
| 422 | Помилка валідації |

## 8. Обмеження

API використовує демонстраційний масив DEMO_TASKS.

Сервер не змінює Pinia, IndexedDB або Kanban-дошку.

Постійне серверне збереження даних планується
через Cloudflare D1 у наступній практичній роботі.
```
