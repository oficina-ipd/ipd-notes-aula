// Ponte entre as páginas e o app. As telas locais (configurar, sem internet, procurar notas)
// recebem window.ipdNotes; o site configurado recebe só window.ipdNotesApp, que abre a tela de procurar.
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "file:") {
  const ouvir = (canal) => (aoReceber) => {
    ipcRenderer.removeAllListeners(canal);
    ipcRenderer.on(canal, (_e, dados) => aoReceber(dados));
  };
  contextBridge.exposeInMainWorld("ipdNotes", {
    config: () => ipcRenderer.invoke("ipd:config"),
    salvarEndereco: (url) => ipcRenderer.invoke("ipd:salvar-endereco", url),
    listarCopia: () => ipcRenderer.invoke("ipd:listar-copia"),
    lerCopia: (rel) => ipcRenderer.invoke("ipd:ler-copia", rel),
    tentarDeNovo: () => ipcRenderer.invoke("ipd:tentar-de-novo"),
    abrirPasta: () => ipcRenderer.invoke("ipd:abrir-pasta"),
    // Procurar notas no computador.
    varrer: () => ipcRenderer.invoke("ipd:varrer"),
    pararVarredura: () => ipcRenderer.invoke("ipd:parar-varredura"),
    ultimaVarredura: () => ipcRenderer.invoke("ipd:ultima-varredura"),
    aoProgressoDaVarredura: ouvir("ipd:varredura-progresso"),
    importarSelecao: (selecao) => ipcRenderer.invoke("ipd:importar-selecao", selecao),
    pararImportacao: () => ipcRenderer.invoke("ipd:parar-importacao"),
    aoProgressoDaImportacao: ouvir("ipd:importacao-progresso"),
    verNoSite: () => ipcRenderer.invoke("ipd:ver-no-site"),
  });
} else if (location.protocol === "https:" || location.protocol === "http:") {
  // Só a origem do site configurado no app (config().url); qualquer outra página fica sem nada.
  let origem = "";
  try {
    origem = ipcRenderer.sendSync("ipd:origem-do-site");
  } catch {
    origem = "";
  }
  if (origem && location.origin === origem) {
    contextBridge.exposeInMainWorld("ipdNotesApp", {
      procurarNotas: () => {
        void ipcRenderer.invoke("ipd:abrir-procurar");
      },
    });
  }
}
