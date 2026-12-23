import path from "node:path";
import { watch, type FSWatcher } from "chokidar";
import { ehTemporario, type Cofre } from "./cofre";
import { ehNota, paraPosix } from "./nomes";

export type EventoDoDisco = {
  tipo: "alterada" | "removida" | "lista";
  caminho?: string;
  hash?: string;
};

/**
 * Observa a pasta de notas e mantém o índice em dia quando arquivos mudam por fora
 * (outro editor, iCloud, Dropbox, o agente via MCP). Avisa a tela por eventos.
 */
export class Observador {
  private watcher: FSWatcher | null = null;
  private ouvintes = new Set<(e: EventoDoDisco) => void>();
  private pendentes = new Map<string, NodeJS.Timeout>();
  private listaPendente: NodeJS.Timeout | null = null;

  constructor(private readonly cofre: Cofre) {}

  iniciar() {
    if (this.watcher) return;
    this.watcher = watch(this.cofre.raiz, {
      ignoreInitial: true,
      ignored: (p: string) => {
        const rel = path.relative(this.cofre.raiz, p);
        if (!rel) return false;
        return rel.split(path.sep).some((parte) => parte.startsWith(".") || parte === "node_modules") || ehTemporario(p);
      },
      awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 },
      depth: 12,
    });
    const tratar = (tipo: "add" | "change" | "unlink" | "addDir" | "unlinkDir", abs: string) => {
      const rel = paraPosix(path.relative(this.cofre.raiz, abs));
      if (tipo === "addDir" || tipo === "unlinkDir") {
        this.agendarLista();
        if (tipo === "unlinkDir") this.cofre.sincronizar();
        return;
      }
      if (!ehNota(rel)) return;
      const anterior = this.pendentes.get(rel);
      if (anterior) clearTimeout(anterior);
      this.pendentes.set(
        rel,
        setTimeout(() => {
          this.pendentes.delete(rel);
          try {
            // Sempre avisa com o hash atual: a tela ignora quando já conhece esse hash
            // (gravação feita por ela mesma). Assim mudanças do agente via MCP também chegam.
            const existe = this.cofre.indexar(rel);
            if (!existe) this.emitir({ tipo: "removida", caminho: rel });
            else {
              const hash = this.cofre.indice.porCaminho(rel)?.hash;
              if (hash) this.emitir({ tipo: "alterada", caminho: rel, hash });
            }
          } catch {
            /* arquivo sumiu no meio do caminho; a próxima sincronização resolve */
          }
          this.agendarLista();
        }, 60),
      );
    };
    this.watcher
      .on("add", (p) => tratar("add", p))
      .on("change", (p) => tratar("change", p))
      .on("unlink", (p) => tratar("unlink", p))
      .on("addDir", (p) => tratar("addDir", p))
      .on("unlinkDir", (p) => tratar("unlinkDir", p))
      .on("error", () => {
        /* sem permissão em alguma subpasta: segue observando o resto */
      });
  }

  /** Avisa a tela que a lista mudou (depois de gravações feitas pelo próprio app também). */
  agendarLista() {
    if (this.listaPendente) clearTimeout(this.listaPendente);
    this.listaPendente = setTimeout(() => {
      this.listaPendente = null;
      this.emitir({ tipo: "lista" });
    }, 80);
  }

  ouvir(fn: (e: EventoDoDisco) => void): () => void {
    this.ouvintes.add(fn);
    return () => this.ouvintes.delete(fn);
  }

  emitir(e: EventoDoDisco) {
    for (const fn of this.ouvintes) {
      try {
        fn(e);
      } catch {
        /* um ouvinte com erro não derruba os outros */
      }
    }
  }

  async parar() {
    await this.watcher?.close();
    this.watcher = null;
  }
}
