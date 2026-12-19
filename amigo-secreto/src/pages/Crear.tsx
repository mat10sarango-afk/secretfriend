import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, normalizar, store, validarNombre } from "../api";
import { confeti } from "../fx";
import { useUi } from "../ui";

export default function Crear() {
  const nav = useNavigate(); const { toast, confirmar, pedirTexto } = useUi();
  const [f, setF] = useState({ name: "", organizer: "", budget: "", date: "", message: "" });
  const [gente, setGente] = useState<string[]>([]);
  const [nuevo, setNuevo] = useState("");
  const [rest, setRest] = useState<[string, string][]>([]);
  const [ra, setRa] = useState(""); const [rb, setRb] = useState("");
  const [busy, setBusy] = useState(false); const [errNombre, setErrNombre] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const agregar = () => {
    const err = validarNombre(nuevo, gente);
    if (err) { toast(err, "error"); setErrNombre(true); return; }
    setGente([...gente, normalizar(nuevo)]); setNuevo(""); setErrNombre(false);
  };
  const editar = async (i: number) => {
    const v = await pedirTexto({ title: "Editar nombre", ok: "Guardar cambios", input: gente[i] });
    if (v === null) return;
    const err = validarNombre(v, gente, i); if (err) return toast(err, "error");
    const viejo = gente[i], nuevoN = normalizar(v);
    setGente(gente.map((g, k) => (k === i ? nuevoN : g)));
    setRest(rest.map(([a, b]) => [a === viejo ? nuevoN : a, b === viejo ? nuevoN : b]));
  };
  const borrar = async (i: number) => {
    if (!await confirmar({ title: `¿Eliminar a ${gente[i]}?`, ok: "Eliminar" })) return;
    const n = gente[i]; setGente(gente.filter((_, k) => k !== i)); setRest(rest.filter(([a, b]) => a !== n && b !== n));
  };
  const addRest = () => {
    if (!ra || !rb || ra === rb) return toast("Elige dos personas distintas para la restricción.", "error");
    if (rest.some(([a, b]) => (a === ra && b === rb) || (a === rb && b === ra))) return toast("Esa restricción ya existe.", "error");
    setRest([...rest, [ra, rb]]); setRa(""); setRb("");
  };
  const crear = async () => {
    if (!normalizar(f.name)) return toast("Escribe el nombre del evento.", "error");
    if (!normalizar(f.organizer)) return toast("Escribe tu nombre como organizador.", "error");
    if (gente.length < 2) return toast("Agrega al menos 2 participantes.", "error");
    setBusy(true);
    try {
      const r = await api.crear({ ...f, date: f.date || null, participants: gente, restrictions: rest });
      store.setA(r.code, r.admin_token); confeti();
      nav(`/sala/${r.code}/admin`, { state: { nueva: true } });
    } catch (e) { toast((e as ApiError).message, "error"); setBusy(false); }
  };

  return (
    <div className="panel">
      <h2>Crea tu Amigo Secreto</h2>
      <p className="sub">Configura el evento. Después podrás ajustar todo desde tu panel, hasta que hagas el sorteo.</p>
      <div className="cols">
        <div className="field"><label htmlFor="n">Nombre del evento</label><input id="n" maxLength={80} value={f.name} onChange={set("name")} placeholder="Amigo Secreto Navidad 2026" /></div>
        <div className="field"><label htmlFor="o">Tu nombre (organizador)</label><input id="o" maxLength={40} value={f.organizer} onChange={set("organizer")} /></div>
        <div className="field"><label htmlFor="b">Presupuesto del regalo</label><input id="b" maxLength={40} value={f.budget} onChange={set("budget")} placeholder="Ej. $20" /></div>
        <div className="field"><label htmlFor="d">Fecha del intercambio</label><input id="d" type="date" value={f.date} onChange={set("date")} /></div>
      </div>
      <div className="field"><label htmlFor="m">Mensaje o instrucciones</label><textarea id="m" maxLength={600} rows={3} value={f.message} onChange={set("message")} placeholder="Ej. Traer el regalo envuelto. Nos vemos a las 7 pm." /></div>

      <div className="count"><span>Participantes</span><em>{gente.length}</em></div>
      <div className="add">
        <input className={errNombre ? "err" : ""} aria-label="Nombre del participante" maxLength={24} value={nuevo} placeholder="Escribe un nombre y pulsa Enter"
               onChange={e => { setNuevo(e.target.value); setErrNombre(false); }} onKeyDown={e => e.key === "Enter" && agregar()} />
        <button className="btn vino" onClick={agregar}>Agregar</button>
      </div>
      <ul className="grid">
        {gente.length === 0 && <li className="vacio">Aún no hay participantes. Escribe el primer nombre arriba.</li>}
        {gente.map((n, i) => (
          <li className="chip" key={n}><span className="av">{n[0].toUpperCase()}</span><span className="nm" title={n}>{n}</span>
            <button className="ib" aria-label={"Editar " + n} onClick={() => editar(i)}>✎</button>
            <button className="ib" aria-label={"Eliminar " + n} onClick={() => borrar(i)}>✕</button></li>
        ))}
      </ul>

      <details className="rest" open={rest.length > 0}>
        <summary>Restricciones (opcional): evitar que dos personas se asignen entre sí</summary>
        <div className="add">
          <select aria-label="Primera persona" value={ra} onChange={e => setRa(e.target.value)}><option value="">Persona 1</option>{gente.map(n => <option key={n}>{n}</option>)}</select>
          <select aria-label="Segunda persona" value={rb} onChange={e => setRb(e.target.value)}><option value="">Persona 2</option>{gente.map(n => <option key={n}>{n}</option>)}</select>
          <button className="btn ghost dark" onClick={addRest}>Agregar restricción</button>
        </div>
        <div className="tags">{rest.map(([a, b], i) => <span key={i} className="tag">{a} ⇄ {b}<button aria-label="Quitar restricción" onClick={() => setRest(rest.filter((_, k) => k !== i))}>✕</button></span>)}</div>
      </details>

      <div className="acts">
        <button className="btn ghost dark" onClick={() => nav("/")}>Volver</button>
        <span className="hint">{gente.length < 2 ? "Se necesitan mínimo 2 participantes." : ""}</span>
        <button className="btn" disabled={busy} onClick={crear}>{busy ? "Creando…" : "Crear sala"}</button>
      </div>
    </div>
  );
}
