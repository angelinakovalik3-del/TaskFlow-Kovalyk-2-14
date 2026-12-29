import { HttpError, json, body, text } from './http.js';

const statuses = ['todo', 'in_progress', 'done'];
const priorities = ['low', 'medium', 'high'];

function choice(value, values) {
  if (!values.includes(value)) {
    throw new HttpError(400, 'Invalid value');
  }
  return value;
}

function validateDueDate(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    throw new HttpError(400, 'Invalid dueDate format');
  }

  const date = new Date(`${value}T00:00:00Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new HttpError(400, 'Invalid dueDate');
  }

  return value;
}

async function values(db, table, data, owner) {
  if (table === 'projects') {
    return [
      text(data.name, 100),
      text(data.description ?? '', 2000, false)
    ];
  }

  const project = data.projectId ?? null;

  if (project !== null) {
    if (
      typeof project !== 'string' ||
      !project.trim()
    ) {
      throw new HttpError(400, 'Invalid project');
    }

    const row = await db.prepare(`
      SELECT id FROM projects
      WHERE id = ? AND owner_id = ?
    `).bind(project, owner).first();

    if (!row) {
      throw new HttpError(404, 'Project not found');
    }
  }

  return [
    text(data.title, 150),
    text(data.description ?? '', 2000, false),
    choice(data.status ?? 'todo', statuses),
    choice(data.priority ?? 'medium', priorities),
    project,
    validateDueDate(data.dueDate)
  ];
}

export async function resourceRoute(request, db, path, owner) {
  const match = path.match(
    /^\/api\/(tasks|projects)(?:\/([^/]+))?$/
  );

  if (!match) {
    throw new HttpError(404, 'Not found');
  }

  const [, table, rawId] = match;
  const id = rawId ?? null;
  const method = request.method;

  const fields = table === 'projects'
    ? ['name', 'description']
    : [
        'title',
        'description',
        'status',
        'priority',
        'projectId',
        'dueDate'
      ];

  // GET: список власних записів
  if (method === 'GET' && id === null) {
    const { results } = await db.prepare(`
      SELECT * FROM ${table}
      WHERE owner_id = ?
      ORDER BY createdAt DESC, id DESC
    `).bind(owner).all();

    return json(results);
  }

  // GET: один власний запис
  if (method === 'GET' && id !== null) {
    const row = await db.prepare(`
      SELECT * FROM ${table}
      WHERE id = ? AND owner_id = ?
    `).bind(id, owner).first();

    if (!row) {
      throw new HttpError(404, 'Not found');
    }

    return json(row);
  }

  // POST: створення запису
  if (method === 'POST' && id === null) {
    const v = await values(
      db, table, await body(request), owner
    );

    const now = new Date().toISOString();

    const columns = [
      'id',
      ...fields,
      'createdAt',
      'updatedAt',
      'owner_id'
    ];

    const placeholders = columns.map(() => '?').join(', ');

    const row = await db.prepare(`
      INSERT INTO ${table}
      (${columns.join(', ')})
      VALUES (${placeholders})
      RETURNING *
    `).bind(
      crypto.randomUUID(),
      ...v,
      now,
      now,
      owner
    ).first();

    return json(row, 201);
  }

  // PUT: оновлення власного запису
  if (method === 'PUT' && id !== null) {
    const v = await values(
      db, table, await body(request), owner
    );

    const assignments = fields
      .map(f => `${f} = ?`)
      .join(', ');

    const row = await db.prepare(`
      UPDATE ${table}
      SET ${assignments}, updatedAt = ?
      WHERE id = ? AND owner_id = ?
      RETURNING *
    `).bind(
      ...v,
      new Date().toISOString(),
      id,
      owner
    ).first();

    if (!row) {
      throw new HttpError(404, 'Not found');
    }

    return json(row);
  }

  // DELETE: видалення власного запису
  if (method === 'DELETE' && id !== null) {
    if (table === 'projects') {
      const project = await db.prepare(`
        SELECT id FROM projects
        WHERE id = ? AND owner_id = ?
      `).bind(id, owner).first();

      if (!project) {
        throw new HttpError(404, 'Not found');
      }

      const task = await db.prepare(`
        SELECT id FROM tasks
        WHERE projectId = ? AND owner_id = ?
        LIMIT 1
      `).bind(id, owner).first();

      if (task) {
        throw new HttpError(409, 'Project is not empty');
      }
    }

    const result = await db.prepare(`
      DELETE FROM ${table}
      WHERE id = ? AND owner_id = ?
    `).bind(id, owner).run();

    if (!result.meta.changes) {
      throw new HttpError(404, 'Not found');
    }

    return json({ ok: true });
  }

  throw new HttpError(405, 'Method not allowed');
}