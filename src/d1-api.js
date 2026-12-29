
const origins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const resources = {
  projects: ['name', 'description'],
  tasks: [
    'title',
    'description',
    'status',
    'priority',
    'projectId',
    'dueDate',
  ],
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function textField(value, name, max, required = false) {
  if (typeof value !== 'string') {
    throw new ApiError(400, `${name}: expected string`);
  }

  const s = value.trim();

  if ((required && !s) || s.length > max) {
    throw new ApiError(400, `${name}: invalid length`);
  }

  return s;
}

// Перевірка дедлайну
function validateDueDate(value) {
  if (
    value === null ||
    value === undefined ||
    value === ''
  ) {
    return null;
  }

  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    throw new ApiError(400, 'Invalid dueDate format');
  }

  const date = new Date(`${value}T00:00:00Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new ApiError(400, 'Invalid dueDate');
  }

  return value;
}

async function readBody(request) {
  if (
    !request.headers
      .get('Content-Type')
      ?.includes('application/json')
  ) {
    throw new ApiError(415, 'Expected application/json');
  }

  let body;

  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, 'Invalid JSON');
  }

  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body)
  ) {
    throw new ApiError(400, 'Expected JSON object');
  }

  return body;
}

// Серверна валідація
async function validate(db, resource, input) {
  const description = textField(
    input.description ?? '',
    'description',
    2000
  );

  if (resource === 'projects') {
    return {
      name: textField(input.name, 'name', 100, true),
      description,
    };
  }

  const title = textField(
    input.title, 'title', 150, true
  );

  const status = input.status ?? 'todo';
  const priority = input.priority ?? 'medium';
  const dueDate = validateDueDate(input.dueDate);

  if (!['todo', 'in_progress', 'done'].includes(status)) {
    throw new ApiError(400, 'Invalid status');
  }

  if (!['low', 'medium', 'high'].includes(priority)) {
    throw new ApiError(400, 'Invalid priority');
  }

  const projectId = input.projectId ?? null;

  if (projectId !== null) {
    if (typeof projectId !== 'string' || !projectId) {
      throw new ApiError(400, 'Invalid projectId');
    }

    const project = await db
      .prepare('SELECT id FROM projects WHERE id = ?')
      .bind(projectId)
      .first();

    if (!project) {
      throw new ApiError(400, 'Project not found');
    }
  }

  return {
    title,
    description,
    status,
    priority,
    projectId,
    dueDate,
  };
}

// Перевірка параметрів пагінації
function pagination(value, name, min, max, fallback) {
  if (value === null) {
    return fallback;
  }

  if (!/^\d+$/.test(value)) {
    throw new ApiError(400, `Invalid ${name}`);
  }

  const number = Number(value);

  if (
    !Number.isSafeInteger(number) ||
    number < min ||
    number > max
  ) {
    throw new ApiError(400, `Invalid ${name}`);
  }

  return number;
}

// Фільтрація, пошук і пагінація
async function listTasks(request, db, json) {
  const params = new URL(request.url).searchParams;

  const status = params.get('status');
  const priority = params.get('priority');
  const search = (params.get('q') ?? '').trim();

  const conditions = [];
  const values = [];

  if (status !== null) {
    const normalizedStatus =
      status === 'progress' ? 'in_progress' : status;

    if (
      !['todo', 'in_progress', 'done']
        .includes(normalizedStatus)
    ) {
      throw new ApiError(400, 'Invalid status');
    }

    conditions.push('status = ?');
    values.push(normalizedStatus);
  }

  if (priority !== null) {
    if (!['low', 'medium', 'high'].includes(priority)) {
      throw new ApiError(400, 'Invalid priority');
    }

    conditions.push('priority = ?');
    values.push(priority);
  }

  if (search.length > 150) {
    throw new ApiError(400, 'Search query is too long');
  }

  if (search) {
    conditions.push('title LIKE ?');
    values.push(`%${search}%`);
  }

  const limit = pagination(
    params.get('limit'),
    'limit',
    1,
    100,
    null
  );

  const offset = pagination(
    params.get('offset'),
    'offset',
    0,
    100000,
    0
  );

  const where = conditions.length
    ? ` WHERE ${conditions.join(' AND ')}`
    : '';

  const total = await db.prepare(
    `SELECT COUNT(*) AS total FROM tasks${where}`
  ).bind(...values).first();

  let sql = `
    SELECT * FROM tasks${where}
    ORDER BY createdAt DESC, id DESC
  `;

  const queryValues = [...values];

  if (limit !== null || offset > 0) {
    sql += ' LIMIT ? OFFSET ?';
    queryValues.push(limit ?? 100, offset);
  }

  const result = await db
    .prepare(sql)
    .bind(...queryValues)
    .all();

  return json({
    data: result.results,
    total: total.total,
  });
}

// CRUD-операції
async function crud(request, db, resource, id, json) {
  const fields = resources[resource];
  const method = request.method;

  // Отримання списку
  if (method === 'GET' && !id) {
    if (resource === 'tasks') {
      return await listTasks(request, db, json);
    }

    const result = await db.prepare(
      `SELECT * FROM ${resource}
       ORDER BY createdAt DESC, id DESC`
    ).all();

    return json({
      data: result.results,
    });
  }

  // Отримання одного запису
  if (method === 'GET' && id) {
    const row = await db.prepare(
      `SELECT * FROM ${resource} WHERE id = ?`
    ).bind(id).first();

    if (!row) {
      throw new ApiError(404, 'Not found');
    }

    return json({ data: row });
  }

  // Створення запису
  if (method === 'POST' && !id) {
    const body = await validate(
      db,
      resource,
      await readBody(request)
    );

    const now = new Date().toISOString();

    const values = fields.map(key => body[key]);

    const columns = [
      'id',
      ...fields,
      'createdAt',
      'updatedAt',
    ];

    const marks = columns
      .map(() => '?')
      .join(', ');

    const row = await db.prepare(
      `INSERT INTO ${resource}
       (${columns.join(', ')})
       VALUES (${marks})
       RETURNING *`
    ).bind(
      crypto.randomUUID(),
      ...values,
      now,
      now
    ).first();

    return json({ data: row }, 201);
  }

  // Редагування запису
  if (method === 'PUT' && id) {
    const body = await validate(
      db,
      resource,
      await readBody(request)
    );

    const assignments = fields
      .map(key => `${key} = ?`)
      .join(', ');

    const row = await db.prepare(
      `UPDATE ${resource}
       SET ${assignments}, updatedAt = ?
       WHERE id = ?
       RETURNING *`
    ).bind(
      ...fields.map(key => body[key]),
      new Date().toISOString(),
      id
    ).first();

    if (!row) {
      throw new ApiError(404, 'Not found');
    }

    return json({ data: row });
  }

  // Видалення запису
  if (method === 'DELETE' && id) {
    const result = await db.prepare(
      `DELETE FROM ${resource} WHERE id = ?`
    ).bind(id).run();

    if (!result.meta.changes) {
      throw new ApiError(404, 'Not found');
    }

    return new Response(null, {
      status: 204,
      headers: json.headers,
    });
  }

  throw new ApiError(405, 'Method not allowed');
}

// Статистика за статусами
async function statistics(db) {
  const result = await db.prepare(
    `SELECT status, COUNT(*) AS count
     FROM tasks
     GROUP BY status`
  ).all();

  const stats = {
    todo: 0,
    in_progress: 0,
    done: 0,
  };

  for (const row of result.results) {
    stats[row.status] = row.count;
  }

  return {
    total:
      stats.todo +
      stats.in_progress +
      stats.done,
    ...stats,
  };
}

// Основний обробник API
export async function handleApi(request, env) {
  const origin = request.headers.get('Origin');

  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  });

  if (origins.has(origin)) {
    headers.set(
      'Access-Control-Allow-Origin',
      origin
    );

    headers.set(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, DELETE, OPTIONS'
    );

    headers.set(
      'Access-Control-Allow-Headers',
      'Content-Type'
    );
  }

  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers,
    });

  json.headers = headers;

  try {
    if (origin && !origins.has(origin)) {
      throw new ApiError(403, 'Origin not allowed');
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers,
      });
    }

    const path = new URL(request.url)
      .pathname.replace(/\/+$/, '');

    // Перевірка підключення до D1
    if (path === '/api/health') {
      if (request.method !== 'GET') {
        throw new ApiError(405, 'Method not allowed');
      }

      await env.DB
        .prepare('SELECT 1 AS ok')
        .first();

      return json({
        status: 'ok',
        database: 'connected',
      });
    }

    // Статистика
    if (
      path === '/api/statistics' ||
      path === '/api/stats'
    ) {
      if (request.method !== 'GET') {
        throw new ApiError(405, 'Method not allowed');
      }

      const stats = await statistics(env.DB);

      if (path === '/api/stats') {
        return json({
          total: stats.total,
          todo: stats.todo,
          progress: stats.in_progress,
          done: stats.done,
        });
      }

      return json({
        data: stats,
      });
    }

    // Перевірка правильності даних
    if (path === '/api/tasks/validate') {
      if (request.method !== 'POST') {
        throw new ApiError(405, 'Method not allowed');
      }

      const input = await readBody(request);

      if (input.status === 'progress') {
        input.status = 'in_progress';
      }

      const normalized = await validate(
        env.DB,
        'tasks',
        input
      );

      return json({
        valid: true,
        normalized,
        message: 'Дані успішно перевірено.',
      });
    }

    // Маршрути проєктів та завдань
    const match =
      /^\/api\/(projects|tasks)(?:\/([^/]+))?\/?$/.exec(path);

    if (!match) {
      throw new ApiError(404, 'Route not found');
    }

    return await crud(
      request,
      env.DB,
      match[1],
      match[2],
      json
    );

  } catch (error) {
    if (error instanceof ApiError) {
      return json({
        error: error.message,
      }, error.status);
    }

    console.error(error);

    return json({
      error: 'Internal server error',
    }, 500);
  }
}
