// Prueba de extremo a extremo usando el MISMO módulo api.ts del front-end (supabase-js -> PostgREST -> Postgres).
import { api, ApiError } from "../../src/api";

const fallos: string[] = [];
const ok = (c: boolean, m: string) => { if (!c) { fallos.push(m); console.log("  ✗ " + m); } };
const falla = async (p: Promise<unknown>, hint: string, m: string) => {
  try { await p; ok(false, m + " (debía fallar)"); } catch (e) { ok((e as ApiError).hint === hint, `${m} (hint ${(e as ApiError).hint})`); }
};

async function flujo(n: number, restricciones: [string, string][]) {
  const nombres = Array.from({ length: n }, (_, i) => `Persona${i + 1}`);
  const { code, admin_token } = await api.crear({ name: "Navidad", organizer: "Ana", budget: "$20", date: "2026-12-24", message: "Hola", participants: nombres, restrictions: restricciones });
  const A = api.admin(code, admin_token);
  const pub = await api.sala(code);
  ok(pub.participants.length === n && pub.status === "open" && pub.date === "2026-12-24", `n=${n}: sala pública correcta`);
  const tokens = new Map<string, string>();
  for (const p of pub.participants) tokens.set(p.name, (await api.reclamar(code, p.id, "1234")).token);
  let est = await A.estado();
  ok(est.claimed === n && est.revealed === 0, `n=${n}: todos reclamaron`);
  await falla(api.reclamar(code, pub.participants[0].id, "9999"), "ya_reclamado", `n=${n}: no se puede suplantar un nombre ya elegido`);
  await A.sortear();
  await falla(A.sortear(), "ya_sorteada", `n=${n}: no se repite el sorteo`);
  await falla(A.agregar("Extra"), "no_editable", `n=${n}: no se edita tras el sorteo`);
  const dest = new Map<string, string>();
  for (const [nombre, tok] of tokens) dest.set(nombre, (await api.descubrir(code, tok)).receiver);
  const recibidos = [...dest.values()];
  ok(new Set(recibidos).size === n, `n=${n}: nadie recibe dos regalos`);
  ok([...dest].every(([a, b]) => a !== b), `n=${n}: nadie se regala a sí mismo`);
  ok(recibidos.every(r => nombres.includes(r)), `n=${n}: todos los destinatarios existen`);
  for (const [a, b] of restricciones) ok(dest.get(a) !== b && dest.get(b) !== a, `n=${n}: restricción ${a}/${b} respetada`);
  est = await A.estado();
  ok(est.revealed === n, `n=${n}: el organizador ve cuántos descubrieron`);
  ok(!JSON.stringify(est).match(/receiver|giver|assign/i), `n=${n}: el panel del organizador no contiene asignaciones`);
  await falla(api.descubrir(code, "x".repeat(48)), "sesion_invalida", `n=${n}: token inválido rechazado`);
  await falla(api.admin(code, tokens.values().next().value as string).estado(), "acceso_denegado", `n=${n}: un participante no puede entrar al panel`);
  return { code, A };
}

const url = process.env.VITE_SUPABASE_URL!, key = process.env.VITE_SUPABASE_ANON_KEY!;
for (const [n, r] of [[2, []], [3, []], [5, []], [8, [["Persona1", "Persona2"], ["Persona3", "Persona4"]]], [25, []]] as [number, [string, string][]][]) {
  console.log(`Flujo completo con ${n} participantes${r.length ? " y restricciones" : ""}`);
  await flujo(n, r);
}
console.log("Errores de validación");
await api.crear({ name: "x", organizer: "y", budget: "", date: null, message: "", participants: ["Ana", "ana"], restrictions: [] }).then(() => ok(false, "duplicados deben fallar"), () => ok(true, ""));
await api.crear({ name: "x", organizer: "y", budget: "", date: null, message: "", participants: ["Solo"], restrictions: [] }).then(() => ok(false, "1 participante debe fallar"), () => ok(true, ""));
await falla(api.sala("NOEXIS"), "not_found", "enlace inexistente");
await falla(api.sala("12"), "not_found", "enlace inválido");

console.log("Acceso directo a las tablas con la clave pública");
for (const t of ["rooms", "participants", "assignments", "restrictions"]) {
  const r = await fetch(`${url}/rest/v1/${t}?select=*`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  ok(r.status === 401 || r.status === 403 || r.status === 404, `tabla ${t} inaccesible (HTTP ${r.status})`);
}
for (const f of ["_hash", "_participante", "_permutacion"]) {
  const r = await fetch(`${url}/rest/v1/rpc/${f}`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: "{}" });
  ok(r.status === 401 || r.status === 403 || r.status === 404, `función interna ${f} inaccesible (HTTP ${r.status})`);
}
console.log(fallos.length ? `\n${fallos.length} FALLOS` : "\nOK: todo el flujo extremo a extremo funciona");
process.exit(fallos.length ? 1 : 0);
