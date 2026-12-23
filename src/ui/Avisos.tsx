"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

type Aviso = {
  id: number;
  tom: "ok" | "erro";
  titulo: string;
  texto?: string;
  acao?: { rotulo: string; fazer: () => void };
};

type Contexto = { avisar: (a: Omit<Aviso, "id">) => void };

const Ctx = createContext<Contexto>({ avisar: () => {} });

export function useAvisos() {
  return useContext(Ctx);
}

export function ProvedorDeAvisos({ children }: { children: React.ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const proximo = useRef(1);

  const fechar = useCallback((id: number) => setAvisos((l) => l.filter((a) => a.id !== id)), []);

  const avisar = useCallback(
    (a: Omit<Aviso, "id">) => {
      const id = proximo.current++;
      setAvisos((l) => [...l.slice(-3), { ...a, id }]);
      setTimeout(() => fechar(id), a.tom === "erro" ? 8000 : a.acao ? 7000 : 3800);
    },
    [fechar],
  );

  const valor = useMemo(() => ({ avisar }), [avisar]);

  return (
    <Ctx.Provider value={valor}>
      {children}
      <div className="avisos" role="status" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso${a.tom === "erro" ? " aviso--erro" : ""}`} role={a.tom === "erro" ? "alert" : undefined}>
            <span className="aviso__marca" aria-hidden="true" />
            <span className="aviso__corpo">
              <span className="aviso__titulo">{a.titulo}</span>
              {a.texto && <span className="aviso__texto">{a.texto}</span>}
            </span>
            {a.acao && (
              <button
                className="aviso__acao"
                onClick={() => {
                  a.acao?.fazer();
                  fechar(a.id);
                }}
              >
                {a.acao.rotulo}
              </button>
            )}
            <button className="botao-icone" aria-label="Fechar aviso" onClick={() => fechar(a.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
