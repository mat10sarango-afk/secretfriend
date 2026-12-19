import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const configured = Boolean(url && key);
const sb = configured
  ? createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  : null;

export class ApiError extends Error {
  constructor(message: string, public hint?: string) { super(message); }
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!sb) throw new ApiError("Falta configurar Supabase (VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY).", "sin_config");
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new ApiError(error.message || "No se pudo conectar. Revisa tu internet e inténtalo de nuevo.", error.hint ?? undefined);
  return data as T;
}

export type Status = "open" | "drawn" | "closed";
export type Persona = { id: string; name: string; claimed: boolean; revealed?: boolean };
export type Sala = { code: string; name: string; organizer: string; budget: string | null; date: string | null; message: string | null; status: Status; participants: Persona[] };
export type AdminSala = Sala & { drawn_at: string | null; restrictions: [string, string][]; claimed: number; revealed: number };
export type Recuperar = { ok: boolean; token?: string; reason?: string; remaining?: number; retry_minutes?: number };
export type NuevaSala = { name: string; organizer: string; budget: string; date: string | null; message: string; participants: string[]; restrictions: [string, string][] };

export const api = {
  crear: (s: NuevaSala) => rpc<{ code: string; admin_token: string }>("crear_sala", {
    p_name: s.name, p_organizer: s.organizer, p_budget: s.budget, p_date: s.date, p_message: s.message,
    p_participants: s.participants, p_restrictions: s.restrictions }),
  sala: (code: string) => rpc<Sala>("sala_publica", { p_code: code }),
  reclamar: (code: string, id: string, pin: string) => rpc<{ token: string }>("reclamar", { p_code: code, p_participant: id, p_pin: pin }),
  recuperar: (code: string, id: string, pin: string) => rpc<Recuperar>("recuperar", { p_code: code, p_participant: id, p_pin: pin }),
  miEstado: (code: string, token: string) => rpc<{ id: string; name: string; status: Status; revealed: boolean }>("mi_estado", { p_code: code, p_token: token }),
  descubrir: (code: string, token: string) => rpc<{ receiver: string }>("descubrir", { p_code: code, p_token: token }),
  admin: (code: string, t: string) => {
    const a = { p_code: code, p_token: t };
    return {
      estado: () => rpc<AdminSala>("admin_estado", a),
      actualizar: (s: { name: string; organizer: string; budget: string; date: string | null; message: string }) =>
        rpc<void>("admin_actualizar_sala", { ...a, p_name: s.name, p_organizer: s.organizer, p_budget: s.budget, p_date: s.date, p_message: s.message }),
      agregar: (name: string) => rpc<string>("admin_agregar", { ...a, p_name: name }),
      editar: (id: string, name: string) => rpc<void>("admin_editar", { ...a, p_id: id, p_name: name }),
      eliminar: (id: string) => rpc<void>("admin_eliminar", { ...a, p_id: id }),
      restricciones: (pairs: [string, string][]) => rpc<void>("admin_restricciones", { ...a, p_pairs: pairs }),
      liberar: (id: string) => rpc<void>("admin_liberar", { ...a, p_id: id }),
      sortear: () => rpc<{ ok: boolean }>("admin_sortear", a),
      reiniciar: () => rpc<void>("admin_reiniciar", a),
      cerrar: () => rpc<void>("admin_cerrar", a),
    };
  },
};

// ---- sesión local (tokens en este navegador) ----
export type Sesion = { token: string; id: string; name: string };
const read = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado */ } };
const del = (k: string) => { try { localStorage.removeItem(k); } catch { /* */ } };
export const store = {
  getP: (c: string) => read<Sesion>("as.p." + c), setP: (c: string, s: Sesion) => write("as.p." + c, s), clearP: (c: string) => del("as.p." + c),
  getA: (c: string) => read<string>("as.a." + c), setA: (c: string, t: string) => write("as.a." + c, t), clearA: (c: string) => del("as.a." + c),
};

export const normalizar = (t: string) => t.replace(/\s+/g, " ").trim();
export const validarNombre = (t: string, lista: string[], ignorar = -1): string => {
  const n = normalizar(t);
  if (!n) return "Escribe un nombre antes de agregarlo.";
  if (n.length > 24) return "El nombre puede tener hasta 24 caracteres.";
  if (lista.some((p, i) => i !== ignorar && p.toLocaleLowerCase("es") === n.toLocaleLowerCase("es"))) return `“${n}” ya está en la lista.`;
  return "";
};
export const fecha = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("es", { dateStyle: "long" }) : null);
export const enlaceSala = (code: string) => `${location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/sala/${code}`;
