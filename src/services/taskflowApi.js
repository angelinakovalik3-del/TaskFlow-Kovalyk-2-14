
const API_BASE_URL =
  import.meta.env.VITE_TASKFLOW_API_URL ||
  'http://127.0.0.1:8787'

const DEFAULT_TIMEOUT = 10000

async function apiRequest(
  path,
  options = {},
  timeout = DEFAULT_TIMEOUT
) {
  const controller = new AbortController()

  const timeoutId = setTimeout(() => {
    controller.abort()
  }, timeout)

  try {
    const response = await fetch(
      `${API_BASE_URL}${path}`,
      {
        ...options,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(options.body
            ? { 'Content-Type': 'application/json' }
            : {}),
          ...options.headers,
        },
      }
    )

    const data = await response.json().catch(() => null)

    if (!response.ok) {
      const error = new Error(
        data?.message ||
        data?.error ||
        'Помилка API'
      )

      error.status = response.status
      error.details = data

      throw error
    }

    return data
  } catch (error) {
    if (error.name === 'AbortError') {
      const timeoutError = new Error(
        'Перевищено час очікування відповіді API.'
      )

      timeoutError.code = 'TIMEOUT'
      throw timeoutError
    }

    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

export function getHealth() {
  return apiRequest('/api/health')
}

export function getTasks({
  status = '',
  priority = '',
  search = '',
  limit = null,
  offset = null,
} = {}) {
  const params = new URLSearchParams()

  if (status) params.set('status', status)
  if (priority) params.set('priority', priority)
  if (search) params.set('q', search)
  if (limit !== null) params.set('limit', String(limit))
  if (offset !== null) params.set('offset', String(offset))

  const query = params.toString()

  return apiRequest(
    `/api/tasks${query ? `?${query}` : ''}`
  )
}

export function getTask(id) {
  return apiRequest(
    `/api/tasks/${encodeURIComponent(id)}`
  )
}

export function validateTask(task) {
  return apiRequest('/api/tasks/validate', {
    method: 'POST',
    body: JSON.stringify(task),
  })
}

export function getStats() {
  return apiRequest('/api/stats')
}
