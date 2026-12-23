import type { Metadata } from "next";
import { Recorte } from "@/ui/reunioes/Recorte";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Trecho de reunião · ipd-notes", robots: { index: false, follow: false } };

/** Página pública de um recorte: quem tem o link ouve só aquele trecho. */
export default async function Pagina({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <Recorte token={token} />;
}
