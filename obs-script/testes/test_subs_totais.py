import unittest

from testes import base  # noqa: F401

from kakazim_panel import subs


class TestTotaisSubs(unittest.TestCase):
    def test_twitch_conta_a_lista_oficial(self):
        t = subs.totais([{"user_id": "1"}, {"user_id": "2"}], {}, True, True)
        self.assertEqual(t["twitch"], 2)

    def test_twitch_sem_lista_fica_none(self):
        self.assertIsNone(subs.totais([], {}, False, True)["twitch"])

    def test_kick_usa_oficial_quando_maior(self):
        t = subs.totais([], {"kick": [{"nome": "a"}], "kickTotalOficial": 4}, True, True)
        self.assertEqual(t["kick"], 4)

    def test_kick_oficial_zero_nao_esconde_quem_o_bot_conhece(self):
        t = subs.totais([], {"kick": [{"nome": "a"}], "kickTotalOficial": 0}, True, True)
        self.assertEqual(t["kick"], 1)

    def test_kick_sem_oficial_usa_lista(self):
        t = subs.totais([], {"kick": [{"nome": "a"}, {"nome": "b"}], "kickTotalOficial": None}, True, True)
        self.assertEqual(t["kick"], 2)

    def test_kick_bot_fora_fica_none(self):
        self.assertIsNone(subs.totais([], {}, True, False)["kick"])


if __name__ == "__main__":
    unittest.main()
