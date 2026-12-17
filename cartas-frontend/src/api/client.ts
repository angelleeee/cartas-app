const BASE = "/api";

// ---- Sesión ----
// El token de la API se guarda en el navegador: dura 30 días, así desde el
// celular no hay que entrar a cada rato.
const TOKEN_KEY = "cartas:token";
/** Evento que avisa a la app que la sesión se cerró (venció o se cerró a mano). */
export const SESION_CERRADA = "cartas:sesion-cerrada";

export const haySesion = () => localStorage.getItem(TOKEN_KEY) != null;

export function cerrarSesion() {
  localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event(SESION_CERRADA));
}

/** Entra con la clave de la app. Si es incorrecta, tira el error para mostrarlo. */
export async function iniciarSesion(password: string) {
  const { token } = await request<{ token: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
  localStorage.setItem(TOKEN_KEY, token);
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // Sesión vencida: se vuelve a la pantalla de entrada.
    if (res.status === 401 && token) cerrarSesion();
    throw new Error(body.error ?? `Error ${res.status} en ${path}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, data: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(data) }),
  put: <T>(path: string, data: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(data) }),
  del: (path: string) => request<void>(path, { method: "DELETE" }),
};
