import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { AdminSala, api, ApiError, enlaceSala, fecha, normalizar, store, validarNombre } from "../api";
import { confeti } from "../fx";
import { copiar, useUi, usePoll } from "../ui";

const estados = { open: "Abierta · esperando el sorteo", drawn: "Sorteo realizado", closed: "Sala cerrada" } as const;

export default function Admin() {
  const code = (useParams().code ?? "").toUpperCase();
  const nueva = Boolean((useLocation().state as { nueva?: boolean } | null)?.nueva);
  const { toast, confirmar, pedirTexto } = useUi();
  const [token] = useState(() => { // el enlace de organizador trae el token en el hash: #t=...
    if (location.hash.startsWith("#t=")) { store.setA(code, location.hash.slice(3)); history.replaceState(null, "", location.pathname); }
    return store.getA(code);
  });
  const [s, setS] = useState<AdminSala | null>(null);
  const [denegado, setDenegado] = useState(!token);
  const [cond, setCond] = useState<{ name: string; organizer: string; budget: string; date: string; message: string } | null>(null);
  const [rest, setRest] = useState<[string, string][] | null>(null);
  const [nuevo, setNuevo] = useState(""); const [ra, setRa] = useState(""); const [rb, setRb] = useState(""); const [busy, setBusy] = useState(false);
  const A = api.admin(code, token ?? "");

  const cargar = async () => {
    try {
      const e = await A.estado(); setS(e);
      setCond(c => c ?? { name: e.name, organizer: e.organizer, budget: e.budget ?? "", date: e.date ?? "", message: e.message ?? "" });
      setRest(r => r ?? e.restrictions);
    } catch (e) { if ((e as ApiError).hint === "acceso_denegado") { store.clearA(code); setDenegado(true); } }
  };
  usePoll(() => { if (token) return cargar(); }, 6000, [code]);

  const run = async (fn: () => Promise<unknown>, ok?: string, reset = false) => {
    setBusy(true);
    try { await fn(); if (reset) { setCond(null); setRest(null); } await cargar(); if (ok) toast(ok); }
    catch (e) { toast((e as ApiError).message, "error"); }
    setBusy(false);
  };

  if (denegado) return (
    <div className="panel centro"><h2>Panel del organizador</h2>
      <p className="sub">Este navegador no tiene acceso de organizador a la sala {code}. Abre el enlace de organizador que se te mostró al crearla.</p>
      <Link className="btn vino" to={"/sala/" + code}>Ir a la invitación</Link></div>
  );
  if (!s || !cond || !rest) return <div className="sorteando"><div className="ruleta" /><h2>Cargando tu sala…</h2></div>;

  const abierta = s.status === "open"; const total = s.participants.length;
  const link = enlaceSala(code); const adminLink = `${link}/admin#t=${token}`;
  const nombre = (id: string) => s.participants.find(p => p.id === id)?.name ?? "?";
  const wa = `https://wa.me/?text=${encodeURIComponent(`🎁 ¡Estás invitado a "${s.name}"! Entra aquí, elige tu nombre y descubre a tu amigo secreto cuando se haga el sorteo: ${link}`)}`;
  const dirtyCond = JSON.stringify(cond) !== JSON.stringify({ name: s.name, organizer: s.organizer, budget: s.budget ?? "", date: s.date ?? "", message: s.message ?? "" });
  const dirtyRest = JSON.stringify([...rest].map(p => [...p].sort()).sort()) !== JSON.stringify([...s.restrictions].map(p => [...p].sort()).sort());
  const c = (k: keyof typeof cond) => ({ value: cond[k], disabled: !abierta, onChange: (e: { target: { value: string } }) => setCond({ ...cond, [k]: e.target.value }) });

  const agregar = () => { const err = validarNombre(nuevo, s.participants.map(p => p.name)); if (err) return toast(err, "error"); run(() => A.agregar(normalizar(nuevo)), "Participante agregado"); setNuevo(""); };
  const editar = async (id: string, actual: string) => {
    const v = await pedirTexto({ title: "Editar nombre", ok: "Guardar cambios", input: actual }); if (v === null) return;
    const err = validarNombre(v, s.participants.map(p => p.name).filter(n => n !== actual)); if (err) return toast(err, "error");
    run(() => A.editar(id, normalizar(v)), "Nombre actualizado");
  };
  const borrar = async (id: string, n: string) => { if (await confirmar({ title: `¿Eliminar a ${n}?`, text: "Saldrá de la sala y de sus restricciones.", ok: "Eliminar" })) run(() => A.eliminar(id), "Participante eliminado", true); };
  const liberar = async (id: string, n: string) => { if (await confirmar({ title: `¿Liberar el nombre de ${n}?`, text: "Se cerrará la sesión actual de esa persona y podrá elegir su nombre de nuevo con un PIN nuevo. Úsalo si alguien se hizo pasar por ella.", ok: "Liberar nombre" })) run(() => A.liberar(id), "Nombre liberado"); };
  const sortear = async () => {
    if (!await confirmar({ title: "¿Iniciar el sorteo?", text: `Se asignará un amigo secreto a las ${total} personas. Nadie podrá ver los resultados de los demás, tampoco tú.`, ok: "Iniciar sorteo" })) return;
    setBusy(true);
    try { await A.sortear(); await cargar(); confeti(); toast("¡Sorteo realizado! Ya pueden descubrir a su amigo secreto."); } catch (e) { toast((e as ApiError).message, "error"); await cargar(); }
    setBusy(false);
  };
  const reiniciar = async () => { if (await confirmar({ title: "¿Reiniciar el sorteo?", text: "Se borrarán las asignaciones actuales y las personas que ya descubrieron a su amigo tendrán que esperar un nuevo sorteo.", ok: "Reiniciar sorteo" })) run(() => A.reiniciar(), "Sorteo reiniciado: la sala está abierta de nuevo"); };
  const cerrar = async () => { if (await confirmar({ title: "¿Cerrar la sala?", text: "Es definitivo: se destruyen las asignaciones y nadie podrá volver a ver su resultado.", ok: "Cerrar sala" })) run(() => A.cerrar(), "Sala cerrada"); };
  const copia = async (t: string, m: string) => { const ok = await copiar(t); toast(ok ? m : "No se pudo copiar. Selecciona el texto y cópialo.", ok ? "ok" : "error"); };

  return (
    <>
      {nueva && <div className="panel exito"><h2>¡Sala creada correctamente!</h2><p className="sub">Comparte el enlace con tus amigos y familiares. Cada uno elegirá su nombre desde su propio dispositivo.</p></div>}
      <div className="panel">
        <div className="top2"><div><h2>{s.name}</h2><p className="sub">Panel del organizador · código {code}</p></div><span className={"estado " + s.status}>{estados[s.status]}</span></div>
        <div className="prog2">
          <div><p>{s.claimed} de {total} ya eligieron su nombre</p><div className="bar"><i style={{ width: `${total ? (s.claimed / total) * 100 : 0}%` }} /></div></div>
          <div><p>{s.revealed} de {total} ya descubrieron a su amigo secreto</p><div className="bar"><i style={{ width: `${total ? (s.revealed / total) * 100 : 0}%` }} /></div></div>
        </div>
        <h3>Enlace de invitación</h3>
        <div className="add"><input readOnly value={link} aria-label="Enlace de invitación" onFocus={e => e.target.select()} />
          <button className="btn vino" onClick={() => copia(link, "Enlace copiado")}>Copiar enlace</button>
          <a className="btn wa" href={wa} target="_blank" rel="noreferrer">Compartir por WhatsApp</a></div>
        <p className="hint">Guarda tu enlace de organizador: es la única forma de volver a administrar la sala desde otro dispositivo.</p>
        <button className="link dark" onClick={() => copia(adminLink, "Enlace de organizador copiado")}>Copiar mi enlace de organizador</button>
      </div>

      <div className="panel">
        <h2>Condiciones del evento</h2>
        {!abierta && <p className="sub">Las condiciones se bloquean después del sorteo. Reinicia el sorteo para modificarlas.</p>}
        <div className="cols">
          <div className="field"><label>Nombre del evento</label><input maxLength={80} {...c("name")} /></div>
          <div className="field"><label>Organizador</label><input maxLength={40} {...c("organizer")} /></div>
          <div className="field"><label>Presupuesto</label><input maxLength={40} {...c("budget")} /></div>
          <div className="field"><label>Fecha del intercambio</label><input type="date" {...c("date")} /></div>
        </div>
        <div className="field"><label>Mensaje o instrucciones</label><textarea rows={3} maxLength={600} {...c("message")} /></div>
        {abierta && <button className="btn vino" disabled={!dirtyCond || busy} onClick={() => run(() => A.actualizar({ ...cond, date: cond.date || null }), "Cambios guardados", true)}>Guardar cambios</button>}
        {s.date && <p className="hint">Intercambio: {fecha(s.date)}</p>}
      </div>

      <div className="panel">
        <div className="count"><h2>Participantes</h2><em>{total}</em></div>
        {abierta && <div className="add"><input aria-label="Nuevo participante" maxLength={24} value={nuevo} placeholder="Agregar un nombre" onChange={e => setNuevo(e.target.value)} onKeyDown={e => e.key === "Enter" && agregar()} />
          <button className="btn vino" disabled={busy} onClick={agregar}>Agregar</button></div>}
        <ul className="grid lista">
          {s.participants.map(p => (
            <li className="chip" key={p.id}><span className="av">{p.name[0].toUpperCase()}</span>
              <span className="nm" title={p.name}>{p.name}<small>{p.revealed ? "Ya descubrió" : p.claimed ? "Eligió su nombre" : "Sin entrar aún"}</small></span>
              {abierta && <><button className="ib" aria-label={"Editar " + p.name} onClick={() => editar(p.id, p.name)}>✎</button>
                <button className="ib" aria-label={"Eliminar " + p.name} onClick={() => borrar(p.id, p.name)}>✕</button></>}
              {p.claimed && s.status !== "closed" && <button className="ib" title="Liberar nombre" aria-label={"Liberar nombre de " + p.name} onClick={() => liberar(p.id, p.name)}>⟲</button>}
            </li>
          ))}
        </ul>
      </div>

      <div className="panel">
        <h2>Restricciones</h2>
        <p className="sub">Parejas que no deben tocarse entre sí (en ningún sentido).</p>
        {abierta && <div className="add"><select aria-label="Persona 1" value={ra} onChange={e => setRa(e.target.value)}><option value="">Persona 1</option>{s.participants.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <select aria-label="Persona 2" value={rb} onChange={e => setRb(e.target.value)}><option value="">Persona 2</option>{s.participants.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button className="btn ghost dark" onClick={() => { if (!ra || !rb || ra === rb) return toast("Elige dos personas distintas.", "error"); if (rest.some(([a, b]) => (a === ra && b === rb) || (a === rb && b === ra))) return toast("Esa restricción ya existe.", "error"); setRest([...rest, [ra, rb]]); setRa(""); setRb(""); }}>Agregar</button></div>}
        <div className="tags">{rest.length === 0 && <span className="hint">Sin restricciones.</span>}
          {rest.map(([a, b], i) => <span key={i} className="tag">{nombre(a)} ⇄ {nombre(b)}{abierta && <button aria-label="Quitar" onClick={() => setRest(rest.filter((_, k) => k !== i))}>✕</button>}</span>)}</div>
        {abierta && dirtyRest && <button className="btn vino" disabled={busy} onClick={() => run(() => A.restricciones(rest), "Restricciones guardadas", true)}>Guardar restricciones</button>}
      </div>

      <div className="panel">
        <h2>Sorteo</h2>
        <p className="sub">{abierta ? "Cuando todos estén en la lista, inicia el sorteo. Se hace una sola vez y el resultado queda guardado. Como organizador no podrás ver las asignaciones: el misterio es para todos." : s.status === "drawn" ? "El sorteo está hecho y guardado. Cada persona ve únicamente su resultado." : "La sala está cerrada."}</p>
        <div className="acts">
          {abierta && <button className="btn" disabled={busy || total < 2} onClick={sortear}>Iniciar sorteo</button>}
          {s.status === "drawn" && <button className="btn ghost dark" disabled={busy} onClick={reiniciar}>Reiniciar sorteo</button>}
          {s.status !== "closed" && <button className="btn vino" disabled={busy} onClick={cerrar}>Cerrar sala</button>}
          {abierta && total < 2 && <span className="hint">Se necesitan mínimo 2 participantes.</span>}
        </div>
      </div>
    </>
  );
}
