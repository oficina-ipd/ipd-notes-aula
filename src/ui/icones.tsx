import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { tamanho?: number };

function Base({ tamanho = 16, children, ...resto }: P & { children: React.ReactNode }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...resto}
    >
      {children}
    </svg>
  );
}

export const Icone = {
  Busca: (p: P) => <Base {...p}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></Base>,
  Pergunta: (p: P) => <Base {...p}><path d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-4 3.5V17H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" /><path d="M10 9.5a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2" /><path d="M12 14.5h.01" /></Base>,
  Mais: (p: P) => <Base {...p}><path d="M12 5v14M5 12h14" /></Base>,
  Nota: (p: P) => <Base {...p}><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /></Base>,
  Hoje: (p: P) => <Base {...p}><rect x="4" y="5" width="16" height="15" rx="1.5" /><path d="M4 10h16M9 3v4M15 3v4" /></Base>,
  Inicio: (p: P) => <Base {...p}><path d="M4 11 12 4l8 7v9H4z" /><path d="M10 20v-5h4v5" /></Base>,
  Pasta: (p: P) => <Base {...p}><path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /></Base>,
  Tag: (p: P) => <Base {...p}><path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16" /></Base>,
  Fixar: (p: P) => <Base {...p}><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z" /><path d="M12 14v6" /></Base>,
  Link: (p: P) => <Base {...p}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></Base>,
  Renomear: (p: P) => <Base {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13 7 4 4" /></Base>,
  Mover: (p: P) => <Base {...p}><path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><path d="M10 14h6m-2-2 2 2-2 2" /></Base>,
  Lixeira: (p: P) => <Base {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></Base>,
  Exportar: (p: P) => <Base {...p}><path d="M12 4v11m-4-4 4 4 4-4" /><path d="M5 19h14" /></Base>,
  Importar: (p: P) => <Base {...p}><path d="M12 15V4m-4 4 4-4 4 4" /><path d="M5 19h14" /></Base>,
  Indice: (p: P) => <Base {...p}><path d="M4 12a8 8 0 0 1 14-5.3L20 9" /><path d="M20 4v5h-5" /><path d="M20 12a8 8 0 0 1-14 5.3L4 15" /><path d="M4 20v-5h5" /></Base>,
  Tema: (p: P) => <Base {...p}><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" /></Base>,
  Teclado: (p: P) => <Base {...p}><rect x="3" y="6" width="18" height="12" rx="1.5" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" /></Base>,
  Menu: (p: P) => <Base {...p}><path d="M4 7h16M4 12h16M4 17h16" /></Base>,
  Fechar: (p: P) => <Base {...p}><path d="m6 6 12 12M18 6 6 18" /></Base>,
  Seta: (p: P) => <Base {...p}><path d="M5 12h14m-5-5 5 5-5 5" /></Base>,
  Divisa: (p: P) => <Base {...p}><path d="m9 6 6 6-6 6" /></Base>,
  Biblioteca: (p: P) => <Base {...p}><path d="M5 4h4v16H5zM10 4h4v16h-4z" /><path d="m15 5 3.8-1 3 15.5-3.8 1z" /></Base>,
  Negrito: (p: P) => <Base {...p} strokeWidth={2.2}><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" /></Base>,
  Italico: (p: P) => <Base {...p}><path d="M10 5h8M6 19h8M14 5l-4 14" /></Base>,
  Riscado: (p: P) => <Base {...p}><path d="M4 12h16M16 6.5C15 5 13.5 4.5 12 4.5c-2.5 0-4 1.3-4 3 0 1.2.7 2 2 2.6M8 17.5c1 1.5 2.5 2 4 2 2.5 0 4-1.4 4-3.2 0-.7-.2-1.3-.6-1.8" /></Base>,
  Codigo: (p: P) => <Base {...p}><path d="m8 8-4 4 4 4M16 8l4 4-4 4" /></Base>,
  BlocoCodigo: (p: P) => <Base {...p}><rect x="3" y="4" width="18" height="16" rx="1.5" /><path d="m9 10-2 2 2 2M15 10l2 2-2 2" /></Base>,
  Lista: (p: P) => <Base {...p}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r=".8" fill="currentColor" /><circle cx="4.5" cy="12" r=".8" fill="currentColor" /><circle cx="4.5" cy="18" r=".8" fill="currentColor" /></Base>,
  ListaNumerada: (p: P) => <Base {...p}><path d="M10 6h10M10 12h10M10 18h10M4 5h1.5v4M4 9h3M4 15.5c0-.8.7-1.5 1.5-1.5S7 14.6 7 15.4c0 1.1-3 1.6-3 3.6h3" /></Base>,
  Tarefa: (p: P) => <Base {...p}><circle cx="12" cy="12" r="8" /><path d="m8.5 12 2.5 2.5 4.5-5" /></Base>,
  Citacao: (p: P) => <Base {...p}><path d="M5 5v14M10 8h9M10 12h9M10 16h6" /></Base>,
  Tabela: (p: P) => <Base {...p}><rect x="3" y="5" width="18" height="14" rx="1.5" /><path d="M3 10h18M9 10v9M15 10v9" /></Base>,
  Imagem: (p: P) => <Base {...p}><rect x="3" y="5" width="18" height="14" rx="1.5" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-8 8" /></Base>,
  Divisoria: (p: P) => <Base {...p}><path d="M4 12h16" /></Base>,
  T1: (p: P) => <Base {...p}><path d="M4 6v12M12 6v12M4 12h8M17 10l2-1.5V18" /></Base>,
  T2: (p: P) => <Base {...p}><path d="M4 6v12M12 6v12M4 12h8M16 11a2 2 0 1 1 3.5 1.3L16 18h4" /></Base>,
  T3: (p: P) => <Base {...p}><path d="M4 6v12M12 6v12M4 12h8M16 9.5h3.5L17.5 13a2.5 2.5 0 1 1-1.6 4.3" /></Base>,
  Markdown: (p: P) => <Base {...p}><rect x="2.5" y="5.5" width="19" height="13" rx="1.5" /><path d="M6 15V9l2.5 3L11 9v6M15.5 9v6m-2-2 2 2 2-2" /></Base>,
  Rede: (p: P) => <Base {...p}><circle cx="6" cy="7" r="2.2" /><circle cx="18" cy="6" r="2.2" /><circle cx="12" cy="17" r="2.6" /><path d="m7.8 8.4 3 6.4M16.6 7.8l-3.4 6.9M8.2 6.8l7.6-.6" /></Base>,
  Microfone: (p: P) => <Base {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" /></Base>,
  Organizar: (p: P) => <Base {...p}><path d="m5 19 9.5-9.5M13 5l.8 2.2L16 8l-2.2.8L13 11l-.8-2.2L10 8l2.2-.8zM18.5 12.5l.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5zM6 4l.5 1.5L8 6l-1.5.5L6 8l-.5-1.5L4 6l1.5-.5z" /></Base>,
  Computador: (p: P) => <Base {...p}><rect x="3" y="5" width="18" height="12" rx="1.5" /><path d="M8 21h8M12 17v4" /></Base>,
  Desfazer: (p: P) => <Base {...p}><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></Base>,
  Cadeado: (p: P) => <Base {...p}><rect x="5" y="11" width="14" height="9" rx="1.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Base>,
};
