// Leitura da cópia local quando não há internet. Só leitura; nada é gravado daqui.
const api = window.ipdNotes;
let notas = [];

const escapar = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const titulo = (c) => c.split("/").pop().replace(/\.md$/, "");

// HTML escrito dentro das notas aparece como texto (nunca é executado aqui).
marked.use({ renderer: { html: (t) => escapar(typeof t === "string" ? t : t.text || "") } });

function desenharLista() {
  const q = document.getElementById("filtro").value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const lista = document.getElementById("lista");
  lista.textContent = "";
  for (const n of notas) {
    if (q && !n.caminho.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().includes(q)) continue;
    const a = document.createElement("a");
    a.href = "#";
    a.textContent = titulo(n.caminho);
    const pasta = n.caminho.includes("/") ? n.caminho.slice(0, n.caminho.lastIndexOf("/")) : "";
    if (pasta) {
      const s = document.createElement("small");
      s.textContent = pasta;
      a.appendChild(s);
    }
    a.onclick = (e) => {
      e.preventDefault();
      abrir(n.caminho);
    };
    a.dataset.caminho = n.caminho;
    lista.appendChild(a);
  }
  if (!lista.children.length) lista.innerHTML = '<p class="vazio">Nenhuma nota na cópia ainda. Ela é feita quando o app abre com internet.</p>';
}

async function abrir(caminho) {
  const texto = await api.lerCopia(caminho);
  const corpo = texto.replace(/^---\n[\s\S]*?\n---\n/, "");
  // [[Nota]] vira link interno da cópia.
  const comLinks = corpo.replace(/\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]/g, (_m, alvo, _s, apelido) => `[${(apelido || alvo).trim()}](#wiki:${encodeURIComponent(alvo.trim())})`);
  const nota = document.getElementById("nota");
  nota.innerHTML = `<h1 class="titulo"></h1>${marked.parse(comLinks, { async: false })}`;
  nota.querySelector("h1.titulo").textContent = titulo(caminho);
  for (const el of nota.querySelectorAll('a[href^="#wiki:"]')) {
    el.className = "wiki";
    el.onclick = (e) => {
      e.preventDefault();
      const nome = decodeURIComponent(el.getAttribute("href").slice(6)).toLowerCase();
      const alvo = notas.find((n) => titulo(n.caminho).toLowerCase() === nome);
      if (alvo) abrir(alvo.caminho);
    };
  }
  for (const el of nota.querySelectorAll('a:not([href^="#wiki:"])')) el.onclick = (e) => e.preventDefault();
  for (const a of document.querySelectorAll("nav a")) a.classList.toggle("ativa", a.dataset.caminho === caminho);
}

document.getElementById("filtro").oninput = desenharLista;
document.getElementById("tentar").onclick = () => api.tentarDeNovo();
document.getElementById("pasta").onclick = () => api.abrirPasta();
api.listarCopia().then((l) => {
  notas = l;
  desenharLista();
});
// Volta sozinho quando a internet voltar.
window.addEventListener("online", () => api.tentarDeNovo());
