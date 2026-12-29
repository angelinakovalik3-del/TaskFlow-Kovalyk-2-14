import {
  SELF,
  env,
  applyD1Migrations
} from "cloudflare:test";

import {
  describe,
  it,
  expect,
  beforeAll
} from "vitest";

const base = "http://example.com";

let tokenA;
let tokenB;
let taskId;

async function api(path, method = "GET", token, data) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (data !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  return SELF.fetch(base + path, {
    method,
    headers,
    body: data === undefined
      ? undefined
      : JSON.stringify(data)
  });
}

describe("TaskFlow API", () => {

  beforeAll(async () => {
    await applyD1Migrations(
      env.DB,
      env.TEST_MIGRATIONS
    );
  });

  it("Health check", async () => {
    const response = await api("/api/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true
    });
  });

  it("Unknown route returns 404", async () => {
    const response = await api("/api/unknown");
    expect(response.status).toBe(404);
  });

  it("Unauthorized access returns 401", async () => {
    const response = await api("/api/tasks");
    expect(response.status).toBe(401);
  });

  it("Register two users", async () => {
    const a = await api(
      "/api/auth/register",
      "POST",
      undefined,
      {
        email: "test-a@example.test",
        password: "TestPassword2026!"
      }
    );

    expect(a.status).toBe(201);
    tokenA = (await a.json()).token;

    const b = await api(
      "/api/auth/register",
      "POST",
      undefined,
      {
        email: "test-b@example.test",
        password: "TestPassword2026!"
      }
    );

    expect(b.status).toBe(201);
    tokenB = (await b.json()).token;
  });

  it("Create task with version 0", async () => {
    const response = await api(
      "/api/tasks",
      "POST",
      tokenA,
      {
        title: "Test task",
        status: "todo",
        priority: "medium"
      }
    );

    expect(response.status).toBe(201);

    const task = await response.json();

    taskId = task.id;

    expect(task.status).toBe("todo");
    expect(task.status_version).toBe(0);
  });

  it("Change status and increase version", async () => {
    const response = await api(
      `/api/tasks/${taskId}/status`,
      "PATCH",
      tokenA,
      {
        status: "in_progress",
        version: 0
      }
    );

    expect(response.status).toBe(200);

    const result = await api(
      `/api/tasks/${taskId}`,
      "GET",
      tokenA
    );

    expect(result.status).toBe(200);

    const task = await result.json();

    expect(task.status).toBe("in_progress");
    expect(task.status_version).toBe(1);
  });

  it("Repeated PATCH does not increase version", async () => {
    const response = await api(
      `/api/tasks/${taskId}/status`,
      "PATCH",
      tokenA,
      {
        status: "in_progress",
        version: 0
      }
    );

    expect(response.status).toBe(200);

    const result = await api(
      `/api/tasks/${taskId}`,
      "GET",
      tokenA
    );

    expect(result.status).toBe(200);

    const task = await result.json();

    expect(task.status_version).toBe(1);
  });

  it("Version conflict returns 409", async () => {
    const response = await api(
      `/api/tasks/${taskId}/status`,
      "PATCH",
      tokenA,
      {
        status: "done",
        version: 0
      }
    );

    expect(response.status).toBe(409);
  });

  it("User data isolation", async () => {
    const response = await api(
      "/api/tasks",
      "GET",
      tokenB
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);

    const update = await api(
      `/api/tasks/${taskId}/status`,
      "PATCH",
      tokenB,
      {
        status: "done",
        version: 1
      }
    );

    expect(update.status).toBe(404);
  });

  it("Deleted task returns 404", async () => {
    const deleted = await api(
      `/api/tasks/${taskId}`,
      "DELETE",
      tokenA
    );

    expect(deleted.status).toBe(200);

    const response = await api(
      `/api/tasks/${taskId}/status`,
      "PATCH",
      tokenA,
      {
        status: "done",
        version: 1
      }
    );

    expect(response.status).toBe(404);
  });

});
