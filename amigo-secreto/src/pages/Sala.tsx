import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, fecha, Sala as SalaT, Sesion, store } from "../api";
import { confeti } from "../fx";
import { Envelope, useUi, usePoll } from "../ui";

export default function Sala() {
  const code = (useParams().code ?? "").toUpperCase();
  const { toast } = useUi();
  const [sala, setSala] = useState<SalaT | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ses, setSes] = useState<Sesion | null>(() => store.getP(code));
  const [pick, setPick] = useState(""); const [pin, setPin] = useState(""); const [busy, setBusy] = useState(false);
  const [fase, setFase] = useState<"cerrado" | "abriendo" | "abierto">("cerrado");
  const [dest, setDest] = useState("");

  usePoll(async () => {
    try { setSala(await api.sala(code)); setErr(null); } catch (e) { if ((e as ApiError).hint === "not_found") setErr((e as ApiError).message); }
  }, 6000, [code]);

  useEffect(() => { // ¿sigue siendo válido el token guardado?
    if (!ses) return;
    api.miEstado(code, ses.token).catch(e => {
      if ((e as ApiError).hint === "sesion_invalida") { store.clearP(code); setSes(null); toast("Tu sesión expiró. Elige tu nombre otra vez.", "error"); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (err) return <div className="panel centro"><h2>Sala no encontrada</h2><p className="sub">{err}</p><Link className="btn vino" to="/">Ir al inicio</Link></div>;
  if (!sala) return <div className="sorteando"><div className="ruleta" /><h2>Abriendo la sala…</h2></div>;

  const elegida = sala.participants.find(p => p.id === pick);
  const pinOk = /^[0-9]{4,6}$/.test(pin);

  const entrar = async () => {
    if (!elegida) return; setBusy(true);
    try {
      let token: string;
      if (!elegida.claimed) token = (await api.reclamar(code, elegida.id, pin)).token;
      else {
        const r = await api.recuperar(code, elegida.id, pin);
        if (!r.ok || !r.token) {
          toast(r.reason === "bloqueado" ? `Demasiados intentos. Prueba de nuevo en ${r.retry_minutes ?? 15} min.` : r.reason === "pin_incorrecto" ? `PIN incorrecto. Te quedan ${r.remaining} intentos.` : "Ese nombre aún no fue elegido.", "error");
          setBusy(false); return;
        }
        token = r.token;
      }
      const s = { token, id: elegida.id, name: elegida.name }; store.setP(code, s); setSes(s); setPin(""); setPick("");
      toast(`¡Hola, ${s.name}!`);
    } catch (e) { toast((e as ApiError).message, "error"); }
    setBusy(false);
  };

  const descubrir = async () => {
    if (!ses || fase !== "cerrado") return; setFase("abriendo");
    try {
      const [r] = await Promise.all([api.descubrir(code, ses.token), new Promise(r => setTimeout(r, 700))]);
      setDest(r.receiver); setFase("abierto"); confeti();
    } catch (e) {
      setFase("cerrado"); toast((e as ApiError).message, "error");
      if ((e as ApiError).hint === "sesion_invalida") { store.clearP(code); setSes(null); }
    }
  };
  const ocultar = () => { setDest(""); setFase("cerrado"); toast("Resultado oculto."); };
  const salir = () => { store.clearP(code); setSes(null); setDest(""); setFase("cerrado"); };
  const f = fecha(sala.date);

  return (
    <>
      <div className="panel invit">
        <h2>{sala.name}</h2>
        <p className="sub">Organiza {sala.organizer}</p>
        <dl>
          {f && <div><dt>Fecha del intercambio</dt><dd>{f}</dd></div>}
          {sala.budget && <div><dt>Presupuesto</dt><dd>{sala.budget}</dd></div>}
          <div><dt>Participantes</dt><dd>{sala.participants.length}</dd></div>
        </dl>
        {sala.message && <blockquote>{sala.message}</blockquote>}
      </div>

      {sala.status === "closed" ? (
        <div className="panel centro"><h3>Esta sala está cerrada</h3><p className="sub">El organizador cerró el evento. Ya no hay resultados disponibles.</p></div>
      ) : !ses ? (
        <div className="panel">
          <h2>¿Quién eres?</h2>
          <p className="sub">Elige tu nombre. Solo tú podrás ver tu resultado, y lo protegerás con un PIN.</p>
          <select aria-label="¿Quién eres?" value={pick} onChange={e => { setPick(e.target.value); setPin(""); }}>
            <option value="">Selecciona tu nombre</option>
            {sala.participants.map(p => <option key={p.id} value={p.id}>{p.name}{p.claimed ? "  ✓ ya elegido" : ""}</option>)}
          </select>
          {elegida && (
            <div className="confirma">
              <h3>{elegida.claimed ? `Recuperar acceso como ${elegida.name}` : `¿Confirmas que eres ${elegida.name}?`}</h3>
              <p className="sub">{elegida.claimed
                ? `${elegida.name} ya fue elegido. Si eres tú, escribe el PIN que creaste. Si no fuiste tú, avísale a ${sala.organizer}: puede liberar tu nombre.`
                : "Crea un PIN de 4 a 6 números. Lo necesitarás para volver a entrar desde otro dispositivo."}</p>
              <div className="add">
                <input type="password" inputMode="numeric" autoComplete="off" maxLength={6} aria-label="PIN" value={pin} placeholder="PIN"
                       onChange={e => setPin(e.target.value.replace(/\D/g, ""))} onKeyDown={e => e.key === "Enter" && pinOk && entrar()} />
                <button className="btn vino" disabled={!pinOk || busy} onClick={entrar}>{elegida.claimed ? "Recuperar acceso" : `Sí, soy ${elegida.name}`}</button>
              </div>
            </div>
          )}
        </div>
      ) : sala.status === "open" ? (
        <div className="panel centro">
          <h2>Hola, {ses.name}</h2>
          <p className="sub">Tu amigo secreto está esperando. El sorteo aún no se ha realizado; esta página se actualizará sola cuando {sala.organizer} lo inicie.</p>
          <div className="ruleta chica" /><div><button className="btn ghost dark" onClick={salir}>No soy {ses.name}</button></div>
        </div>
      ) : (
        <div className="escena">
          <h2>Hola, {ses.name}</h2>
          <p>{fase === "abierto" ? "¡Es momento de preparar una sorpresa!" : "Tu amigo secreto está esperando. Asegúrate de que solo tú estés mirando la pantalla."}</p>
          <Envelope open={fase === "abierto"} shaking={fase === "abriendo"} name={dest} />
          <div className="pie">
            {fase !== "abierto"
              ? <button className="btn" disabled={fase === "abriendo"} onClick={descubrir}>Descubrir a mi amigo secreto</button>
              : <button className="btn vino" onClick={ocultar}>Ocultar resultado</button>}
          </div>
          {fase === "cerrado" && <button className="link" onClick={salir}>No soy {ses.name}</button>}
        </div>
      )}
    </>
  );
}
