export const metadata = { title: "Como exportar do Notion · ipd-notes" };

export default function Pagina() {
  return (
    <main className="rolagem rolagem--pagina" style={{ maxWidth: 640, margin: "0 auto", padding: "48px 20px" }}>
      <p className="boas-vindas__marca">
        Notas<span className="ponto-quadrado" />
      </p>
      <h1 className="estado__titulo">Como exportar do Notion</h1>
      <p className="entrar__apoio">Páginas, imagens e bases. Cada linha da base vira uma nota.</p>
      <ol>
        <li>No Notion, abra a página. Para o espaço inteiro: Settings → Export all workspace content.</li>
        <li>Formato: Markdown & CSV. Inclua as subpáginas.</li>
        <li>Baixe o .zip.</li>
        <li>No IPD Notes: Biblioteca → Importar, e solte o .zip.</li>
        <li>Se passar de 3,5 MB, no computador rode npm run importar -- caminho/do.zip. No modo online, crie o Primeiro acesso antes.</li>
      </ol>
      <p className="estado__nota">PDF não entra. Um .csv só com cabeçalho também não. Os menus do Notion podem mudar; o formato certo é Markdown e CSV.</p>
    </main>
  );
}
