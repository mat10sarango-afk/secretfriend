import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Gift } from "../ui";

export default function Home() {
  const nav = useNavigate();
  const [code, setCode] = useState("");
  const ir = (e: FormEvent) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) nav("/sala/" + c); };
  return (
    <section className="hero">
      <Gift />
      <h1>AMIGO SECRETO</h1>
      <p>La magia está en descubrir quién te tocó</p>
      <button className="btn" onClick={() => nav("/crear")}>Crear mi Amigo Secreto</button>
      <div className="how">
        <div><b>Crea la sala</b><span>Pon el nombre del evento, el presupuesto, la fecha y la lista de participantes.</span></div>
        <div><b>Comparte el enlace</b><span>Cada quien lo abre en su celular, elige su nombre y crea un PIN personal.</span></div>
        <div><b>Sorteo en un clic</b><span>Tú lo inicias. Nadie, ni siquiera tú, puede ver quién le toca a quién.</span></div>
        <div><b>Cada uno descubre el suyo</b><span>Un sobre, un poco de misterio y confeti. Solo tú ves tu resultado.</span></div>
      </div>
      <form className="codigo" onSubmit={ir}>
        <label htmlFor="cod">¿Ya tienes un código de sala?</label>
        <div className="add"><input id="cod" value={code} maxLength={6} onChange={e => setCode(e.target.value)} placeholder="Ej. ABC234" autoCapitalize="characters" />
          <button className="btn ghost">Entrar</button></div>
      </form>
    </section>
  );
}
