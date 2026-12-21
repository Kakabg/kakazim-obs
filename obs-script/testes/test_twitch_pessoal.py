"""Token pessoal da Twitch (chat do painel) vencido: apaga e explica o que fazer."""

import unittest

from testes import base  # noqa: F401

from kakazim_panel import store
from kakazim_panel.http_util import ErroHttp
from kakazim_panel.twitch import device_auth_pessoal as dap


class TestTokenPessoalVencido(unittest.TestCase):
    def setUp(self):
        self._original = dap.requisitar

    def tearDown(self):
        dap.requisitar = self._original

    def test_refresh_recusado_apaga_token_e_explica(self):
        store.salvar_token_twitch_chat_pessoal("a", "r", 0, "1", "kakabg")

        def falha(*args, **kwargs):
            raise ErroHttp(400, '{"status":400,"message":"Invalid refresh token"}')

        dap.requisitar = falha
        with self.assertRaises(RuntimeError) as ctx:
            dap.obter_access_token_valido()
        self.assertIn("Autorizar minha conta Twitch", str(ctx.exception))
        self.assertFalse(dap.autorizada())


if __name__ == "__main__":
    unittest.main()
