export interface ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
}

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  let payload: { error?: { code?: string; message?: string; details?: unknown } } = {};
  try {
    payload = await res.json();
  } catch {
    // Non-JSON error body
  }
  const err = new Error(payload.error?.message || `Request failed with status ${res.status}`) as ApiError;
  err.status = res.status;
  err.code = payload.error?.code || 'HTTP_ERROR';
  err.details = payload.error?.details;
  return err;
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        setAccessToken(null);
        return null;
      }
      const data = (await res.json()) as { accessToken?: string };
      if (data.accessToken) {
        setAccessToken(data.accessToken);
        return data.accessToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {}
): Promise<T> {
  const { skipAuthRefresh, headers, ...rest } = options;

  const makeHeaders = (token: string | null) => {
    const h = new Headers(headers);
    if (!h.has('Content-Type') && !(rest.body instanceof FormData)) {
      h.set('Content-Type', 'application/json');
    }
    if (token) {
      h.set('Authorization', `Bearer ${token}`);
    }
    return h;
  };

  let res = await fetch(`/api/v1${path}`, {
    ...rest,
    credentials: 'include',
    headers: makeHeaders(accessToken),
  });

  if (res.status === 401 && !skipAuthRefresh && !path.startsWith('/auth/login')) {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      res = await fetch(`/api/v1${path}`, {
        ...rest,
        credentials: 'include',
        headers: makeHeaders(nextToken),
      });
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

export async function apiFetchBlob(path: string): Promise<Blob> {
  const makeHeaders = (token: string | null) => {
    const h = new Headers();
    if (token) h.set('Authorization', `Bearer ${token}`);
    return h;
  };

  let res = await fetch(`/api/v1${path}`, {
    credentials: 'include',
    headers: makeHeaders(accessToken),
  });

  if (res.status === 401) {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      res = await fetch(`/api/v1${path}`, {
        credentials: 'include',
        headers: makeHeaders(nextToken),
      });
    }
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return res.blob();
}

export function uploadFileWithProgress<T>(
  path: string,
  formData: FormData,
  onProgress: (loadedBytes: number, totalBytes: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/v1${path}`);
    xhr.withCredentials = true;
    if (accessToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    }

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        onProgress(e.loaded, e.total);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as T);
        } else {
          const err = new Error(parsed.error?.message || `Upload failed (${xhr.status})`) as ApiError;
          err.status = xhr.status;
          err.code = parsed.error?.code || 'UPLOAD_ERROR';
          reject(err);
        }
      } catch {
        reject(new Error(`Upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during file upload.'));
    xhr.send(formData);
  });
}
