/*
 * ipd-notes · cache para abrir sem internet (modo online).
 * - Arquivos do app: guardados na primeira visita.
 * - Notas e lista: sempre tenta a rede; sem rede, mostra a última cópia guardada neste aparelho.
 * - Cada conta tem a própria caixa de notas. A tela diz de quem é a sessão; sem conta, nada é guardado nem devolvido.
 * - Ao sair, a tela pede e as caixas de notas são apagadas.
 * - Nada que grava passa por aqui; gravações sem internet ficam na tela e são reenviadas pelo app.
 */
const VERSAO = "ipd-notes-v4";
const APP = `${VERSAO}-app`;
const CONTA = `${VERSAO}-conta`;
const PREFIXO_DADOS = `${VERSAO}-dados-`;
const CHAVE_DA_CONTA = "/__ipd-notes-conta";

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(APP)
      .then((c) => c.addAll(["/", "/manifest.webmanifest", "/icones/icone-192.png", "/icones/icone-512.png", "/icones/apple-touch-icon.png"]))
      .catch(() => {}),
  );
  self.skipWaiting();
});

// A versão nova apaga as caixas antigas, inclusive a v3, que guardava notas de qualquer conta junto.
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((nomes) => Promise.all(nomes.filter((n) => !n.startsWith(VERSAO)).map((n) => caches.delete(n)))).then(() => self.clients.claim()),
  );
});

/** Conta da sessão atual. `undefined`: ainda não lida; `null`: ninguém. */
let conta;

function contaValida(dono) {
  return typeof dono === "string" && /^[A-Za-z0-9-]{1,64}$/.test(dono) ? dono : null;
}

async function contaAtual() {
  if (conta !== undefined) return conta;
  try {
    const guardada = await (await caches.open(CONTA)).match(CHAVE_DA_CONTA);
    if (conta === undefined) conta = guardada ? contaValida(await guardada.text()) : null;
  } catch {
    if (conta === undefined) conta = null;
  }
  return conta;
}

/** Troca a conta. As caixas de notas de qualquer outra conta são apagadas: o servidor tem tudo. */
async function trocarConta(nova) {
  conta = nova;
  const nomes = await caches.keys();
  await Promise.all(nomes.filter((n) => n.startsWith(PREFIXO_DADOS) && n !== PREFIXO_DADOS + nova).map((n) => caches.delete(n)));
  const c = await caches.open(CONTA);
  if (nova) await c.put(CHAVE_DA_CONTA, new Response(nova));
  else await c.delete(CHAVE_DA_CONTA);
}

self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.tipo !== "conta" && d.tipo !== "sair") return;
  const nova = d.tipo === "conta" ? contaValida(d.dono) : null;
  const responder = (ok) => e.ports && e.ports[0] && e.ports[0].postMessage({ ok });
  e.waitUntil(
    trocarConta(nova).then(
      () => responder(true),
      () => responder(false),
    ),
  );
});

const DADOS_GUARDADOS = ["/api/notas", "/api/nota", "/api/arquivo", "/api/saude"];

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icones/")) {
    e.respondWith(
      caches
        .open(APP)
        .then((c) => c.match(req))
        .then(
          (achou) =>
            achou ||
            fetch(req).then((r) => {
              if (r.ok) caches.open(APP).then((c) => c.put(req, r.clone()));
              return r;
            }),
        ),
    );
    return;
  }

  if (DADOS_GUARDADOS.includes(url.pathname)) {
    e.respondWith(redePrimeiro(req));
    return;
  }

  if (req.mode === "navigate" && !url.pathname.startsWith("/api/") && !url.pathname.startsWith("/c/") && url.pathname !== "/entrar") {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok && !r.redirected) caches.open(APP).then((c) => c.put("/", r.clone()));
          return r;
        })
        .catch(() =>
          caches
            .open(APP)
            .then((c) => c.match("/"))
            .then((r) => r || new Response("Sem internet e sem cópia guardada ainda.", { status: 503 })),
        ),
    );
  }
});

async function redePrimeiro(req) {
  const dono = await contaAtual();
  try {
    const r = await fetch(req);
    // Só guarda se a conta não mudou enquanto a resposta viajava.
    if (r.ok && dono && conta === dono) {
      const copia = r.clone();
      caches.open(PREFIXO_DADOS + dono).then((c) => c.put(req, copia));
    }
    return r;
  } catch {
    const atual = await contaAtual();
    const guardada = atual ? await (await caches.open(PREFIXO_DADOS + atual)).match(req) : undefined;
    if (guardada) return guardada;
    return new Response(JSON.stringify({ erro: "Sem internet e esta nota ainda não foi aberta neste aparelho.", codigo: "sem-conexao" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
}
