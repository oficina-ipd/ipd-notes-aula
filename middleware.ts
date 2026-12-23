import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { ehUuid } from "@/reunioes/util";

/**
 * Modo local: o servidor só atende o próprio computador (127.0.0.1/localhost).
 * Modo online: só entra quem fez login com um e-mail da lista IPD_NOTES_EMAILS
 * (ou quem manda uma chave pessoal válida, conferida na própria rota).
 * Nos dois modos, pedidos que gravam pela tela precisam do cabeçalho X-IPD-Notes,
 * que outro site não consegue mandar.
 */
const HOSTS_LOCAIS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const PUBLICAS = ["/entrar", "/api/saude", "/api/conta", "/manifest.webmanifest", "/sw.js", "/icones/", "/icon.png", "/c/", "/api/recortes/", "/api/webhooks/"];

export async function middleware(req: NextRequest) {
  const online = process.env.IPD_NOTES_MODO === "online";
  const caminho = req.nextUrl.pathname;
  const ehApi = caminho.startsWith("/api/");
  const comChave = req.headers.get("authorization")?.startsWith("Bearer ");

  if (!online) {
    const host = (req.headers.get("host") ?? "").replace(/:\d+$/, "").toLowerCase();
    if (!HOSTS_LOCAIS.has(host)) return new NextResponse("Acesso permitido só a partir deste computador.", { status: 403 });
  }

  // O aviso da transcrição (AssemblyAI) chega sem sessão; a rota confere o próprio segredo.
  const ehWebhook = caminho.startsWith("/api/webhooks/");
  if (ehApi && !["GET", "HEAD", "OPTIONS"].includes(req.method) && !comChave && !ehWebhook) {
    const origem = req.headers.get("origin");
    if (origem) {
      let ok = false;
      try {
        const o = new URL(origem);
        ok = online ? o.host === req.nextUrl.host || o.host === req.headers.get("host") : HOSTS_LOCAIS.has(o.hostname.toLowerCase());
      } catch {
        ok = false;
      }
      if (!ok) return NextResponse.json({ erro: "Origem não permitida.", codigo: "origem" }, { status: 403 });
    }
    if (req.headers.get("x-ipd-notes") !== "1") {
      return NextResponse.json({ erro: "Pedido sem a identificação do app.", codigo: "origem" }, { status: 403 });
    }
  }

  if (!online) return NextResponse.next();
  if (PUBLICAS.some((p) => caminho === p || caminho.startsWith(p.endsWith("/") ? p : `${p}/`)) || (ehApi && comChave)) {
    return NextResponse.next();
  }

  // Renova a sessão do Supabase e confere quem é.
  let resposta = NextResponse.next({ request: req });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "", {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (lista) => {
        for (const c of lista) req.cookies.set(c.name, c.value);
        resposta = NextResponse.next({ request: req });
        for (const c of lista) resposta.cookies.set(c.name, c.value, c.options);
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const permitidos = (process.env.IPD_NOTES_EMAILS ?? "").split(/[,\s;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const email = data.user?.email?.toLowerCase();
  if (data.user && email && permitidos.includes(email)) return resposta;

  if (ehApi) return NextResponse.json({ erro: "Entre na sua conta para ver as notas.", codigo: "NaoAutenticado" }, { status: 401 });
  const entrar = req.nextUrl.clone();
  entrar.pathname = "/entrar";
  entrar.search = data.user ? "?motivo=sem-acesso" : "";
  const reuniao = req.nextUrl.searchParams.get("reuniao");
  if (caminho === "/" && req.nextUrl.searchParams.get("ver") === "reunioes" && ehUuid(reuniao)) {
    entrar.searchParams.set("reuniao", reuniao);
  }
  return NextResponse.redirect(entrar);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
