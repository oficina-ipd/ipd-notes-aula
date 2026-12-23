#!/usr/bin/env python3
"""Gera o arquivo (sem chaves) que o macOS pode assinar com 'shortcuts sign'."""
from argparse import ArgumentParser
from pathlib import Path
from plistlib import FMT_BINARY, dump
from urllib.parse import urlsplit
from uuid import NAMESPACE_URL, uuid5

NOME = "Enviar reunião ao IPD Notes"


def texto(*partes):
    s, refs = "", {}
    for p in partes:
        if isinstance(p, str):
            s += p
        else:
            refs["{%d, 1}" % (len(s.encode("utf-16-le")) // 2)] = p
            s += "\ufffc"
    return {"Value": {"string": s, **({"attachmentsByRange": refs} if refs else {})}, "WFSerializationType": "WFTextTokenString"}


def variavel(ref):
    return {"Value": ref, "WFSerializationType": "WFTextTokenAttachment"}


def dicionario(campos):
    itens = []
    for chave, valor in campos.items():
        if isinstance(valor, bool):
            valor, tipo = {"Value": valor, "WFSerializationType": "WFNumberSubstitutableState"}, 4
        else:
            valor, tipo = (texto(*valor) if isinstance(valor, tuple) else texto(valor)), 0
        itens.append({"WFItemType": tipo, "WFKey": texto(chave), "WFValue": valor})
    return {"Value": {"WFDictionaryFieldValueItems": itens}, "WFSerializationType": "WFDictionaryFieldValue"}


def gerar(site):
    acoes = []

    def acao(identificador, saida=None, **p):
        ref = None
        if saida:
            p["UUID"] = str(uuid5(NAMESPACE_URL, f"{NOME}/{len(acoes)}/{saida}")).upper()
            p["CustomOutputName"] = saida
            ref = {"Type": "ActionOutput", "OutputName": saida, "OutputUUID": p["UUID"]}
        acoes.append({"WFWorkflowActionIdentifier": f"is.workflow.actions.{identificador}", "WFWorkflowActionParameters": p})
        return ref

    chave = acao("gettext", "Chave do IPD Notes", WFTextActionText="")
    arquivo = {"Type": "ExtensionInput"}
    # O Gravador exporta uma gravação em M4A. O resumo dá o título quando estiver pronto.
    auth = dicionario({"Authorization": ("Bearer ", chave)})

    def campo(resposta, campo, nome):
        return acao("getvalueforkey", nome, WFInput=variavel(resposta), WFDictionaryKey=texto(campo), WFGetDictionaryValueType="Value")

    criada = acao("downloadurl", "Resposta da reunião", WFURL=texto(site, "/api/reunioes"), WFHTTPMethod="POST",
                  WFHTTPHeaders=auth, WFHTTPBodyType="JSON", WFJSONValues=dicionario({
                      "arquivo": "Reunião presencial.m4a", "mime": "audio/mp4", "presencial": True,
                  }))
    envio = campo(criada, "envio", "Envio")
    url = campo(envio, "url", "URL de envio")
    reuniao = campo(criada, "reuniao", "Reunião")
    rid = campo(reuniao, "id", "ID da reunião")
    acao("downloadurl", WFURL=texto(url), WFHTTPMethod="PUT", WFHTTPBodyType="File", WFFormValues=dicionario({}),
         WFHTTPHeaders=dicionario({"Content-Type": "audio/mp4", "x-upsert": "false"}), WFRequestVariable=variavel(arquivo))
    acao("downloadurl", WFURL=texto(site, "/api/reunioes/", rid, "/processar"), WFHTTPMethod="POST",
         WFHTTPHeaders=auth, WFHTTPBodyType="JSON", WFJSONValues=dicionario({}))
    acao("openurl", WFInput=texto(site, "/?ver=reunioes&reuniao=", rid), **{"Show-WFInput": True})

    return {
        "WFWorkflowName": NOME,
        "WFWorkflowClientVersion": "4000",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": 431817727, "WFWorkflowIconGlyphNumber": 59511},
        "WFWorkflowTypes": ["ActionExtension"],
        "WFWorkflowInputContentItemClasses": ["WFAVAssetContentItem", "WFGenericFileContentItem"],
        "WFWorkflowHasShortcutInputVariables": True,
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowImportQuestions": [{
            "ActionIndex": 0, "Category": "Parameter", "ParameterKey": "WFTextActionText",
            "Text": "Cole a chave pessoal criada para este atalho no IPD Notes.", "DefaultValue": "",
        }],
        "WFWorkflowActions": acoes,
    }


if __name__ == "__main__":
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("--site", required=True, help="Origem HTTPS da sua instalação, sem caminho.")
    cli.add_argument("--saida", type=Path, required=True)
    args = cli.parse_args()
    site = args.site.rstrip("/")
    u = urlsplit(site)
    if u.scheme != "https" or not u.hostname or u.username or u.password or u.path or u.query or u.fragment:
        cli.error("--site precisa ser uma origem HTTPS, sem usuário, caminho ou parâmetros.")
    with args.saida.open("wb") as f:
        dump(gerar(site), f, fmt=FMT_BINARY)
