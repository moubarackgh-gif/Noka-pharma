import { auth } from './firebase';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function getAuthHeaders(required = false): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    if (required) {
      throw new ApiError(401, 'Veuillez vous connecter pour effectuer cette action.');
    }
    return {};
  }
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

export async function apiFetchJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    auth?: 'required' | 'optional' | 'none';
  } = {}
): Promise<T> {
  const authMode = options.auth ?? 'required';
  const authHeaders =
    authMode === 'none' ? {} : await getAuthHeaders(authMode === 'required');

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...authHeaders,
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Erreur serveur (${res.status}).`;
    throw new ApiError(res.status, errMsg);
  }

  return data as T;
}
