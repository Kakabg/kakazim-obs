"""Botão "Atualizar painel" (kakazim_panel/atualizador.py) - sem rede."""

import io
import tempfile
import unittest
import zipfile
from pathlib import Path

from testes import base  # noqa: F401

from kakazim_panel import atualizador


def zip_de(arquivos):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for nome, conteudo in arquivos.items():
            zf.writestr(nome, conteudo)
    return buf.getvalue()


class TestAtualizador(unittest.TestCase):
    def test_destino(self):
        d = atualizador.destino_do_arquivo
        self.assertEqual(d("kakazim-obs-main/obs-script/kakazim_obs.py"), Path("kakazim_obs.py"))
        self.assertEqual(d("kakazim-obs-main/obs-script/public/app.js"), Path("public/app.js"))
        self.assertIsNone(d("kakazim-obs-main/README.md"))
        self.assertIsNone(d("kakazim-obs-main/obs-script/data/store.json"))
        self.assertIsNone(d("kakazim-obs-main/obs-script/../fora.py"))
        self.assertIsNone(d("kakazim-obs-main/obs-script/public/"))

    def test_aplica_sem_tocar_em_data(self):
        with tempfile.TemporaryDirectory() as pasta:
            (Path(pasta) / "data").mkdir()
            (Path(pasta) / "data" / "store.json").write_text("meus tokens")
            (Path(pasta) / "kakazim_obs.py").write_text("velho")
            conteudo = zip_de(
                {
                    "kakazim-obs-main/obs-script/kakazim_obs.py": "novo",
                    "kakazim-obs-main/obs-script/public/app.js": "js",
                    "kakazim-obs-main/obs-script/data/store.json": "apagaria tudo",
                    "kakazim-obs-main/README.md": "fora",
                }
            )
            self.assertEqual(atualizador.aplicar_zip(conteudo, pasta), 2)
            self.assertEqual((Path(pasta) / "kakazim_obs.py").read_text(), "novo")
            self.assertEqual((Path(pasta) / "public" / "app.js").read_text(), "js")
            self.assertEqual((Path(pasta) / "data" / "store.json").read_text(), "meus tokens")
            self.assertFalse((Path(pasta) / "README.md").exists())


if __name__ == "__main__":
    unittest.main()


class TestVersaoDoZip(unittest.TestCase):
    def _zip(self, comentario):
        import io, zipfile
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("kakazim-obs-main/obs-script/a.py", "x")
            zf.comment = comentario
        return buf.getvalue()

    def test_le_o_commit_do_comentario(self):
        from kakazim_panel import atualizador
        sha = "a" * 40
        self.assertEqual(atualizador.versao_do_zip(self._zip(sha.encode())), sha)

    def test_comentario_estranho_vira_none(self):
        from kakazim_panel import atualizador
        self.assertIsNone(atualizador.versao_do_zip(self._zip(b"oi")))
        self.assertIsNone(atualizador.versao_do_zip(b"nao e zip"))
