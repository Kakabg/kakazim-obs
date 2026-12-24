"""Checklist antes da live (kakazim_panel/checklist.py) - regras puras, sem OBS."""

import unittest

from testes import base  # noqa: F401

from kakazim_panel import checklist

AGORA = 10_000_000


def mic(nome="Mic", aparelho="A", mudo=False, ativo=True, global_=False):
    return {"nome": nome, "aparelho": aparelho, "mudo": mudo, "ativo": ativo, "global": global_}


def item(itens, chave):
    return next(i for i in itens if i["chave"] == chave)


class TestChecklist(unittest.TestCase):
    def avaliar(self, fontes, conhecidos=None, estado=None, bot=AGORA):
        return checklist.avaliar(fontes, conhecidos or {}, estado or {}, bot, agora_ms=AGORA)

    def test_microfone_ok(self):
        m = item(self.avaliar([mic(), mic("Webcam", ativo=False)], {"Mic": "A"}), "microfone")
        self.assertTrue(m["ok"])

    def test_sem_leitura_ainda(self):
        self.assertIsNone(item(self.avaliar(None), "microfone")["ok"])

    def test_mic_global_ligado(self):
        m = item(self.avaliar([mic(ativo=False), mic("Mic/Aux", global_=True)]), "microfone")
        self.assertFalse(m["ok"])
        self.assertEqual(m["texto"], "Mic global ligado")

    def test_dois_microfones_na_cena(self):
        self.assertEqual(item(self.avaliar([mic(), mic("Webcam")]), "microfone")["texto"], "2 microfones ligados")

    def test_segundo_microfone_no_mudo_nao_conta(self):
        self.assertTrue(item(self.avaliar([mic(), mic("Webcam", mudo=True)]), "microfone")["ok"])

    def test_sem_microfone_na_cena_nao_e_erro(self):
        m = item(self.avaliar([mic(ativo=False)]), "microfone")
        self.assertEqual(m["texto"], "Cena sem microfone")
        self.assertIsNone(m["ok"])

    def test_mudo_nao_acusa(self):
        self.assertNotEqual(item(self.avaliar([mic(mudo=True)]), "microfone")["ok"], False)

    def test_trocou_de_aparelho(self):
        m = item(self.avaliar([mic(aparelho="B")], {"Mic": "A"}), "microfone")
        self.assertEqual(m["texto"], "Microfone trocou de aparelho")

    def test_servicos(self):
        estado = {"twitch": {"atualizadoEm": AGORA - 1000}, "kick": {"atualizadoEm": AGORA - 10 * 60 * 1000}}
        itens = self.avaliar([mic()], estado=estado, bot=AGORA - 5 * 60 * 1000)
        self.assertTrue(item(itens, "twitch")["ok"])
        self.assertFalse(item(itens, "kick")["ok"])
        self.assertFalse(item(itens, "bot")["ok"])
        self.assertIsNone(item(self.avaliar([mic()], bot=None), "bot")["ok"])


class TestMicrofoneEscolhido(unittest.TestCase):
    ESC = {"nome": "Quadcast", "aparelho": "Q"}

    def mic(self, fontes):
        return item(checklist.avaliar(fontes, {}, {}, AGORA, agora_ms=AGORA, escolhido=self.ESC), "microfone")

    def test_quadcast_na_cena(self):
        m = self.mic([mic("Quadcast", "Q"), mic("Webcam", "W", ativo=False)])
        self.assertTrue(m["ok"])
        self.assertEqual(m["texto"], "Quadcast")

    def test_quadcast_no_mudo_nao_acusa(self):
        self.assertTrue(self.mic([mic("Quadcast", "Q", mudo=True)])["ok"])

    def test_outro_microfone_no_lugar(self):
        self.assertEqual(self.mic([mic("Webcam", "W"), mic("Quadcast", "Q", ativo=False)])["texto"], "Outro microfone ligado")

    def test_outro_junto(self):
        self.assertFalse(self.mic([mic("Quadcast", "Q"), mic("Webcam", "W")])["ok"])

    def test_outro_no_mudo_nao_conta(self):
        self.assertTrue(self.mic([mic("Quadcast", "Q"), mic("Webcam", "W", mudo=True)])["ok"])

    def test_global_conta_como_outro(self):
        self.assertFalse(self.mic([mic("Quadcast", "Q"), mic("Mic/Aux", "G", ativo=False, global_=True)])["ok"])

    def test_trocou_de_aparelho_conta_como_outro(self):
        self.assertEqual(self.mic([mic("Quadcast", "X")])["texto"], "Outro microfone ligado")

    def test_cena_sem_microfone(self):
        m = self.mic([mic("Webcam", "W", ativo=False), mic("Quadcast", "Q", ativo=False)])
        self.assertEqual(m["texto"], "Cena sem microfone")
        self.assertIsNone(m["ok"])

if __name__ == "__main__":
    unittest.main()


class TestChecklistChatPessoal(unittest.TestCase):
    def test_chat_desautorizado_fica_vermelho_mesmo_com_dados(self):
        agora = 1_000_000
        estado = {"twitch": {"atualizadoEm": agora}, "kick": {"atualizadoEm": agora}}
        itens = {i["chave"]: i for i in checklist.avaliar([], {}, estado, agora, agora_ms=agora, chat_ok={"twitch": True, "kick": False})}
        self.assertTrue(itens["twitch"]["ok"])
        self.assertFalse(itens["kick"]["ok"])
        self.assertIn("Autorizar minha conta Kick", itens["kick"]["dica"])


class TestMicrofoneCodigoNovo(unittest.TestCase):
    def _fontes(self, aparelho, nome_aparelho):
        return [{"nome": "Quadcast", "aparelho": aparelho, "aparelhoNome": nome_aparelho, "mudo": False, "ativo": True, "global": False}]

    def test_mesmo_nome_codigo_novo_fica_verde(self):
        escolhido = {"nome": "Quadcast", "aparelho": "{velho}", "aparelhoNome": "Microfone (HyperX QuadCast S)"}
        itens = checklist.avaliar(self._fontes("{novo}", "Microfone (HyperX QuadCast S)"), {}, {}, None, escolhido=escolhido)
        self.assertTrue(itens[0]["ok"])

    def test_outro_aparelho_de_verdade_continua_avisando(self):
        escolhido = {"nome": "Quadcast", "aparelho": "{velho}", "aparelhoNome": "Microfone (HyperX QuadCast S)"}
        itens = checklist.avaliar(self._fontes("{novo}", "Microfone (Logitech BRIO)"), {}, {}, None, escolhido=escolhido)
        self.assertFalse(itens[0]["ok"])
