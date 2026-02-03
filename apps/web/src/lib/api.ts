const API_URL = import.meta.env.VITE_API_URL ?? '';

export const apiFetch = async <T>(path: string, options?: RequestInit): Promise<T> => {
  const headers: Record<string, string> = {
    ...(options?.headers ?? {})
  };
  const hasBody = options?.body !== undefined && options?.body !== null;
  if (hasBody && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_URL}${path}`, {
    credentials: 'include',
    headers,
    ...options
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || res.statusText);
  }
  return res.json() as Promise<T>;
};

export const apiPost = async <T>(path: string, body?: unknown): Promise<T> => {
  return apiFetch<T>(path, {
    method: 'POST',
    body: body ? JSON.stringify(body) : undefined
  });
};

export const apiPut = async <T>(path: string, body?: unknown): Promise<T> => {
  return apiFetch<T>(path, {
    method: 'PUT',
    body: body ? JSON.stringify(body) : undefined
  });
};

export const apiDelete = async <T>(path: string): Promise<T> => {
  return apiFetch<T>(path, { method: 'DELETE' });
};
