"""Token pessoal (chat do painel) vencido na Twitch e na Kick: apaga e explica o que fazer."""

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


class TestTokenPessoalKickVencido(unittest.TestCase):
    def test_kick_invalid_grant_apaga_token_e_explica(self):
        from kakazim_panel.kick import oauth_pessoal as op

        store.salvar_token_kick_chat_pessoal("a", "r", 0, "1", "kakabg")
        original = op.requisitar

        def falha(*args, **kwargs):
            raise ErroHttp(502, '{"erro":"Falha ao renovar token na Kick: (401): {\\"error\\":\\"invalid_grant\\"}"}')

        op.requisitar = falha
        try:
            with self.assertRaises(RuntimeError) as ctx:
                op.obter_access_token_valido()
        finally:
            op.requisitar = original
        self.assertIn("Autorizar minha conta Kick", str(ctx.exception))
        self.assertFalse(store.buscar_token_kick_chat_pessoal().get("refreshToken"))
