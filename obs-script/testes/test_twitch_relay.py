"""Sub/follow da Twitch pelos dois caminhos (EventSub direto e relay do bot) não duplicam."""

import unittest

from testes import base  # noqa: F401

from kakazim_panel import hub


class TestTwitchPeloRelay(unittest.TestCase):
    def setUp(self):
        hub._eventos_twitch_vistos.clear()
        self.registrados = []
        self._original = hub._registrar_atividade
        hub._registrar_atividade = lambda item: self.registrados.append(
            {**item, "ts": getattr(hub._contexto_evento, "timestamp", None)}
        )

    def tearDown(self):
        hub._registrar_atividade = self._original

    def test_mesmo_sub_pelos_dois_caminhos_entra_uma_vez(self):
        evento = {"user_id": "42", "user_name": "fulano", "is_gift": False}
        hub._tratar_evento_twitch("channel.subscribe", evento)
        hub._tratar_evento_twitch_do_relay("channel.subscribe", evento, 1700000000000)
        self.assertEqual(len(self.registrados), 1)

    def test_sub_com_obs_fechado_usa_a_hora_real(self):
        hub._tratar_evento_twitch_do_relay("channel.subscription.message", {"user_id": "7", "user_name": "x", "cumulative_months": 3}, 1700000000000)
        self.assertEqual(len(self.registrados), 1)
        self.assertEqual(self.registrados[0]["ts"], 1700000000000)
        self.assertIsNone(getattr(hub._contexto_evento, "timestamp", None))

    def test_relay_ignora_outros_tipos(self):
        hub._tratar_evento_twitch_do_relay("channel.chat.message", {"chatter_user_name": "x"}, 1)
        self.assertEqual(self.registrados, [])


if __name__ == "__main__":
    unittest.main()
