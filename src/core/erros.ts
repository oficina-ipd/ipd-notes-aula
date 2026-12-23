/** Erro causado por entrada inválida; a mensagem é mostrada para a pessoa. */
export class ErroDeUso extends Error {
  readonly status = 400;
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroDeUso";
  }
}

export class NaoEncontrada extends Error {
  readonly status = 404;
  constructor(mensagem = "Essa nota não existe mais. Ela pode ter sido apagada ou movida por fora do app.") {
    super(mensagem);
    this.name = "NaoEncontrada";
  }
}

export class JaExiste extends Error {
  readonly status = 409;
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "JaExiste";
  }
}

/** A nota mudou no disco depois que foi aberta. Leva a versão do disco para a tela de conflito. */
export class Conflito extends Error {
  readonly status = 409;
  constructor(
    readonly disco: { corpo: string; hash: string; tags: string[]; fixada: boolean },
  ) {
    super("Esta nota foi alterada fora do app enquanto você editava.");
    this.name = "Conflito";
  }
}
