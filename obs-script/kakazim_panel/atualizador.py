"""Botão "Atualizar painel": baixa a versão mais nova do kakazim-obs no
GitHub (repositório público) e copia por cima da pasta obs-script/.

- Nunca mexe em data/ (tokens, histórico e o store.json ficam intactos).
- Só escreve dentro da pasta obs-script/ (nada de caminho com ".." ou
  absoluto vindo do ZIP).
- Guarda o commit instalado em data/versao_painel.txt para saber se já está
  na versão mais nova.
- O código novo só vale depois de fechar e abrir o OBS (o Python já carregou
  os módulos antigos).
"""

import io
import os
import threading
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

from . import config
from .http_util import USER_AGENT_PADRAO

REPOSITORIO = "Kakabg/kakazim-obs"
URL_ZIP = f"https://codeload.github.com/{REPOSITORIO}/zip/refs/heads/main"
PASTA_NO_ZIP = "obs-script"
PASTAS_PROTEGIDAS = {"data"}
TIMEOUT_S = 30

_lock = threading.Lock()


def _baixar(url, accept=None):
    headers = {"User-Agent": USER_AGENT_PADRAO}
    if accept:
        headers["Accept"] = accept
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=TIMEOUT_S) as resp:
        return resp.read()


def _arquivo_versao(base):
    return Path(base) / "data" / "versao_painel.txt"


def versao_instalada(base):
    try:
        return _arquivo_versao(base).read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


def destino_do_arquivo(nome_no_zip):
    """Caminho relativo (dentro de obs-script/) de um arquivo do ZIP, ou None
    se ele não deve ser copiado (fora de obs-script/, pasta protegida,
    caminho suspeito ou pasta)."""
    if nome_no_zip.endswith("/"):
        return None
    partes = PurePosixPath(nome_no_zip).parts
    # "kakazim-obs-main/obs-script/..." -> o que vem depois de obs-script
    if len(partes) < 3 or partes[1] != PASTA_NO_ZIP:
        return None
    resto = partes[2:]
    if any(p in ("..", "") or ":" in p or p.startswith("/") or "\\" in p for p in resto):
        return None
    if resto[0] in PASTAS_PROTEGIDAS:
        return None
    return Path(*resto)


def aplicar_zip(conteudo_zip, base):
    """Copia os arquivos de obs-script/ do ZIP para `base`. Devolve quantos copiou."""
    base = Path(base).resolve()
    copiados = 0
    with zipfile.ZipFile(io.BytesIO(conteudo_zip)) as zf:
        for info in zf.infolist():
            relativo = destino_do_arquivo(info.filename)
            if relativo is None:
                continue
            alvo = (base / relativo).resolve()
            if base not in alvo.parents:
                continue
            alvo.parent.mkdir(parents=True, exist_ok=True)
            temporario = alvo.with_name(alvo.name + ".novo")
            temporario.write_bytes(zf.read(info))
            os.replace(temporario, alvo)
            copiados += 1
    return copiados


def versao_do_zip(conteudo_zip):
    """O ZIP que o GitHub gera traz o commit (sha de 40 letras) no comentário
    do arquivo. Assim não precisamos perguntar à API do GitHub, que tem
    limite de 60 pedidos por hora por internet (e operadoras dividem o mesmo
    endereço entre muitos clientes - dava "rate limit exceeded")."""
    try:
        with zipfile.ZipFile(io.BytesIO(conteudo_zip)) as zf:
            comentario = zf.comment.decode("ascii", "ignore").strip()
    except zipfile.BadZipFile:
        return None
    return comentario if len(comentario) == 40 and all(c in "0123456789abcdef" for c in comentario) else None


def atualizar():
    """Baixa e aplica a versão nova. Devolve {"atualizado": bool, "mensagem": str}."""
    if not _lock.acquire(blocking=False):
        return {"atualizado": False, "mensagem": "Já estou atualizando, aguarde."}
    try:
        base = config.diretorio_base
        try:
            conteudo = _baixar(URL_ZIP)
        except Exception as erro:  # noqa: BLE001
            return {"atualizado": False, "mensagem": f"Não consegui falar com o GitHub ({erro})."}

        mais_nova = versao_do_zip(conteudo)
        if mais_nova and mais_nova == versao_instalada(base):
            return {"atualizado": False, "mensagem": "O painel já está na versão mais nova."}

        try:
            copiados = aplicar_zip(conteudo, base)
        except Exception as erro:  # noqa: BLE001
            return {"atualizado": False, "mensagem": f"Falha ao copiar a versão nova ({erro})."}
        if copiados == 0:
            return {"atualizado": False, "mensagem": "O arquivo baixado veio vazio. Nada foi mudado."}

        if mais_nova:
            arquivo = _arquivo_versao(base)
            arquivo.parent.mkdir(parents=True, exist_ok=True)
            arquivo.write_text(mais_nova, encoding="utf-8")
        print(f"[Atualizar] Painel atualizado ({copiados} arquivos, versão {(mais_nova or '?')[:7]}).")
        return {"atualizado": True, "mensagem": "Painel atualizado! Feche e abra o OBS para usar a versão nova."}
    finally:
        _lock.release()
