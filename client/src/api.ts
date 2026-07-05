interface FetchOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};

  // Use provided token, or fall back to localStorage
  const token = opts.token ?? localStorage.getItem("journaling_token");
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  if (opts.body) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(url, {
    method: opts.method || (opts.body ? "POST" : "GET"),
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await res.json();

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error?.code || "UNKNOWN",
      data?.error?.message || res.statusText,
    );
  }

  return data as T;
}
