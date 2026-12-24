"""Checklist antes da live (issue #2): confere o microfone e os serviços.

As fontes de áudio são lidas do OBS pelo kakazim_obs.py (num timer da thread
principal, a cada poucos segundos) e chegam aqui como uma lista de dicts:

    {"nome": "Mic", "aparelho": "<device_id>", "mudo": False,
     "ativo": True,   # aparece na cena que está no ar (Programa)
     "global": False} # é o "Mic/Aux" global de Configurações > Áudio

`avaliar` é pura (testável sem OBS) e devolve os itens que o painel mostra,
cada um {"chave", "ok": bool | None, "texto", "dica"}. ok None = sem dado.
"""

import time

# Sem atualização da Twitch/Kick há mais que isso = conexão com problema.
LIMITE_SEM_DADOS_MS = 3 * 60 * 1000


def mesmo_aparelho_com_codigo_novo(escolhido, mic):
    """O Windows trocou só o código do aparelho (ex.: depois de atualizar a
    BIOS), mas é o mesmo microfone: o nome do aparelho continua igual."""
    if not escolhido or not mic:
        return False
    return (
        bool(escolhido.get("aparelho")) and bool(mic.get("aparelho")) and mic["aparelho"] != escolhido["aparelho"]
        and bool(escolhido.get("aparelhoNome")) and escolhido.get("aparelhoNome") == mic.get("aparelhoNome")
    )


def _cena_sem_microfone():
    # Cena sem microfone ligado (ex: ABERTURA, ENCERRAMENTO) é de propósito:
    # não acusa erro, fica cinza.
    return {"chave": "microfone", "ok": None, "texto": "Cena sem microfone", "dica": "Nenhum microfone ligado nesta cena. Tudo bem se for de propósito (abertura, encerramento)."}


def _nome(fonte):
    return "Mic/Aux global" if fonte.get("global") else (fonte.get("nome") or "?")


def _microfone(fontes, conhecidos, escolhido=None):
    """Regra combinada com o Caíque: só acusa (vermelho) quando tem OUTRO
    microfone ligado além do escolhido. Mudo e cena sem microfone não acusam.
    "Ligado" = na cena no ar (ou o Mic/Aux global) e fora do mudo."""
    if fontes is None:
        return {"chave": "microfone", "ok": None, "texto": "Microfone: lendo o OBS...", "dica": ""}

    ligados = [f for f in fontes if (f.get("ativo") or f.get("global")) and not f.get("mudo")]

    if escolhido and escolhido.get("nome"):
        nome = escolhido["nome"]
        mic = next((f for f in fontes if f.get("nome") == nome and not f.get("global")), None)
        outros = [f for f in ligados if f is not mic]
        if outros:
            nomes = ", ".join(_nome(f) for f in outros)
            return {"chave": "microfone", "ok": False, "texto": "Outro microfone ligado", "dica": f'Além do "{nome}", está ligado: {nomes}.'}
        if mic is None:
            return {"chave": "microfone", "ok": None, "texto": f"{nome} não encontrado", "dica": f'A fonte "{nome}" não existe mais no OBS. Escolha de novo na engrenagem.'}
        if not mic.get("ativo"):
            return _cena_sem_microfone()
        if mesmo_aparelho_com_codigo_novo(escolhido, mic):
            return {"chave": "microfone", "ok": True, "texto": nome, "dica": f'Usando "{nome}"' + (" (no mudo)." if mic.get("mudo") else ".")}
        if escolhido.get("aparelho") and mic.get("aparelho") and mic["aparelho"] != escolhido["aparelho"]:
            return {"chave": "microfone", "ok": False, "texto": "Outro microfone ligado", "dica": f'A fonte "{nome}" está usando outro aparelho (o Windows pode ter trocado). Se foi de propósito, escolha de novo na engrenagem.'}
        return {"chave": "microfone", "ok": True, "texto": nome, "dica": f'Usando "{nome}"' + (" (no mudo)." if mic.get("mudo") else ".")}

    # Sem microfone escolhido: só acusa dois ao mesmo tempo ou o global.
    if len(ligados) > 1:
        nomes = ", ".join(_nome(f) for f in ligados)
        return {"chave": "microfone", "ok": False, "texto": "2 microfones ligados", "dica": f"Ligados ao mesmo tempo: {nomes}. Dá eco ou voz dobrada."}
    if ligados and ligados[0].get("global"):
        return {"chave": "microfone", "ok": False, "texto": "Mic global ligado", "dica": "Desligue o Mic/Aux em Configurações > Áudio: ele vaza em todas as cenas."}
    no_ar = [f for f in fontes if f.get("ativo") and not f.get("global")]
    if not no_ar:
        return _cena_sem_microfone()
    mic = no_ar[0]
    esperado = conhecidos.get(mic.get("nome"))
    if esperado and mic.get("aparelho") and mic.get("aparelho") != esperado:
        return {
            "chave": "microfone",
            "ok": False,
            "texto": "Microfone trocou de aparelho",
            "dica": f'A fonte "{mic.get("nome")}" está usando outro aparelho. Se foi de propósito, clique para aceitar o novo.',
        }
    return {"chave": "microfone", "ok": True, "texto": "Microfone", "dica": f'Usando a fonte "{mic.get("nome")}".'}


def _conexao(chave, nome, atualizado_em, agora_ms, chat_ok=True):
    if atualizado_em is not None and agora_ms - atualizado_em <= LIMITE_SEM_DADOS_MS and chat_ok is False:
        # Os números chegam (verde antes), mas o chat do painel não manda
        # mensagem: a autorização pessoal venceu. Mostra para resolver ANTES da live.
        return {
            "chave": chave,
            "ok": False,
            "texto": f"{nome}: chat",
            "dica": f'O chat do painel na {nome} está desautorizado. No OBS: Ferramentas > Scripts > kakazim_obs > '
            f'"Autorizar minha conta {nome} (pessoal, pra chat)".',
        }
    if atualizado_em is None:
        return {"chave": chave, "ok": None, "texto": nome, "dica": f"Ainda sem dados da {nome}."}
    ok = agora_ms - atualizado_em <= LIMITE_SEM_DADOS_MS
    return {
        "chave": chave,
        "ok": ok,
        "texto": nome,
        "dica": f"{nome} conectada." if ok else f"Faz mais de 3 minutos sem notícias da {nome}.",
    }


def avaliar(fontes, conhecidos, estado, bot_ok_em, agora_ms=None, escolhido=None, chat_ok=None):
    """Itens do checklist. `estado` = hub._estado (twitch/kick); `bot_ok_em` = última resposta do kakazim-bot (ms)."""
    agora_ms = agora_ms if agora_ms is not None else int(time.time() * 1000)
    itens = [_microfone(fontes, conhecidos, escolhido)]
    if bot_ok_em is None:
        itens.append({"chave": "bot", "ok": None, "texto": "Bot", "dica": "Ainda sem resposta do kakazim-bot."})
    else:
        ok = agora_ms - bot_ok_em <= 60 * 1000
        itens.append({"chave": "bot", "ok": ok, "texto": "Bot", "dica": "Kakazim-bot respondendo." if ok else "O kakazim-bot não responde há mais de 1 minuto."})
    chat_ok = chat_ok or {}
    itens.append(_conexao("twitch", "Twitch", (estado.get("twitch") or {}).get("atualizadoEm"), agora_ms, chat_ok.get("twitch", True)))
    itens.append(_conexao("kick", "Kick", (estado.get("kick") or {}).get("atualizadoEm"), agora_ms, chat_ok.get("kick", True)))
    return itens
