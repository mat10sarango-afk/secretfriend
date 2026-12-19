import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";

type Kind = "ok" | "error";
type Opts = { title: string; text?: string; ok?: string; input?: string };
type Ctx = { toast: (m: string, k?: Kind) => void; confirmar: (o: Opts) => Promise<boolean>; pedirTexto: (o: Opts) => Promise<string | null> };
const UiCtx = createContext<Ctx>(null!);
export const useUi = () => useContext(UiCtx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: Kind }[]>([]);
  const [dlg, setDlg] = useState<{ o: Opts; res: (v: string | null) => void } | null>(null);
  const [val, setVal] = useState("");
  const seq = useRef(0);
  const toast = useCallback((msg: string, kind: Kind = "ok") => {
    const id = ++seq.current; setToasts(t => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3400);
  }, []);
  const abrir = useCallback((o: Opts) => new Promise<string | null>(res => { setVal(o.input ?? ""); setDlg({ o, res }); }), []);
  const confirmar = useCallback(async (o: Opts) => (await abrir(o)) !== null, [abrir]);
  const pedirTexto = useCallback((o: Opts) => abrir({ ...o, input: o.input ?? "" }), [abrir]);
  const cerrar = (v: string | null) => { dlg?.res(v); setDlg(null); };
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (dlg?.o.input !== undefined) { ref.current?.focus(); ref.current?.select(); } }, [dlg]);

  return (
    <UiCtx.Provider value={{ toast, confirmar, pedirTexto }}>
      {children}
      <div id="toasts" role="status" aria-live="polite">{toasts.map(t => <div key={t.id} className={"toast " + t.kind}>{t.msg}</div>)}</div>
      {dlg && (
        <div className="modal" onMouseDown={e => { if (e.target === e.currentTarget) cerrar(null); }}
             onKeyDown={e => { if (e.key === "Escape") cerrar(null); if (e.key === "Enter") cerrar(dlg.o.input !== undefined ? val : "ok"); }}>
          <div className="box" role="dialog" aria-modal="true" aria-label={dlg.o.title}>
            <h3>{dlg.o.title}</h3>
            {dlg.o.text && <p>{dlg.o.text}</p>}
            {dlg.o.input !== undefined && <input ref={ref} maxLength={24} value={val} onChange={e => setVal(e.target.value)} />}
            <div className="pie">
              <button className="btn ghost dark" onClick={() => cerrar(null)}>Cancelar</button>
              <button className="btn vino" autoFocus={dlg.o.input === undefined} onClick={() => cerrar(dlg.o.input !== undefined ? val : "ok")}>{dlg.o.ok ?? "Aceptar"}</button>
            </div>
          </div>
        </div>
      )}
    </UiCtx.Provider>
  );
}

// Consulta periódica (pausa si la pestaña está oculta) para mantener la información sincronizada.
export function usePoll(fn: () => void | Promise<void>, ms: number, deps: unknown[]) {
  const f = useRef(fn); f.current = fn;
  useEffect(() => {
    let vivo = true;
    const tick = () => { if (vivo && !document.hidden) void f.current(); };
    tick(); const id = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => { vivo = false; clearInterval(id); document.removeEventListener("visibilitychange", tick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export async function copiar(texto: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(texto); return true; } catch {
    const t = document.createElement("textarea"); t.value = texto; document.body.append(t); t.select();
    const ok = document.execCommand("copy"); t.remove(); return ok;
  }
}

export function Envelope({ open, shaking, name }: { open: boolean; shaking: boolean; name: string }) {
  return (
    <div className={"stage" + (open ? " abierto" : "") + (shaking ? " espera" : "")}>
      <div className="carta"><small>Tu amigo secreto es</small><strong>{name}</strong><span>★ ★ ★</span></div>
      <div className="env"><div className="flap" /><div className="seal">★</div></div>
    </div>
  );
}

export function Gift() {
  return (
    <svg className="gift" viewBox="0 0 120 130" aria-hidden="true">
      <ellipse cx="60" cy="122" rx="42" ry="6" fill="#0006" />
      <rect x="16" y="56" width="88" height="62" rx="8" fill="#7a1730" /><rect x="52" y="56" width="16" height="62" fill="#e0b455" />
      <g className="lid"><rect x="10" y="38" width="100" height="24" rx="8" fill="#9b2342" /><rect x="52" y="38" width="16" height="24" fill="#f3d78b" />
        <path d="M60 38C40 6 14 16 32 34 42 40 56 38 60 38ZM60 38C80 6 106 16 88 34 78 40 64 38 60 38Z" fill="none" stroke="#e0b455" strokeWidth="7" strokeLinejoin="round" /></g>
      <g fill="#f3d78b"><path d="M14 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /><path d="M104 14l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z" /></g>
    </svg>
  );
}
