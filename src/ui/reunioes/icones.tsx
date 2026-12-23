import type { SVGProps } from "react";

// Ícones só deste módulo, no mesmo traço de src/ui/icones.tsx.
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

export const IconeReu = {
  Microfone: (p: P) => <Base {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" /></Base>,
  Tocar: (p: P) => <Base {...p}><path d="M7 4.5v15l12-7.5z" fill="currentColor" /></Base>,
  Pausar: (p: P) => <Base {...p} strokeWidth={2.4}><path d="M8 5v14M16 5v14" /></Base>,
  Tesoura: (p: P) => <Base {...p}><circle cx="6" cy="6.5" r="2.5" /><circle cx="6" cy="17.5" r="2.5" /><path d="M8.2 8 20 18M8.2 16 20 6" /></Base>,
  Mais: (p: P) => <Base {...p}><circle cx="5" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="19" cy="12" r="1.2" fill="currentColor" /></Base>,
  Voltar: (p: P) => <Base {...p}><path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5" /><path d="M4 4v4.5h4.5" /></Base>,
};
