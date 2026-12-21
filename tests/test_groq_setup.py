"""Exercise the interactive setup without network, real credentials or VPS writes."""
import contextlib
import io
import pathlib
import runpy
import unittest
from unittest.mock import patch


class SetupTest(unittest.TestCase):
    def test_hidden_retries(self):
        fake = "gsk_" + "example-only." * 3
        for value in (fake, f'export GROQ_API_KEY="{fake}"', "Bearer " + fake):
            output = io.StringIO()
            with (
                patch("sys.stdin.isatty", return_value=True),
                patch("pathlib.Path.exists", return_value=False),
                patch("pathlib.Path.is_symlink", return_value=False),
                patch("builtins.input", return_value="FREE"),
                patch("getpass.getpass", side_effect=["", "gsk_••••", value]),
                patch("urllib.request.build_opener") as opener,
                contextlib.redirect_stderr(output),
                patch.object(output, "isatty", return_value=True),
                self.assertRaisesRegex(SystemExit, "Groq check failed"),
            ):
                opener.return_value.open.side_effect = TimeoutError
                runpy.run_path(str(pathlib.Path(__file__).parents[1] / "scripts/set-groq.py"))
            opener.return_value.open.assert_called_once()
            request = opener.return_value.open.call_args.args[0]
            self.assertEqual(request.get_header("Authorization"), "Bearer " + fake)
            self.assertIn("Nothing was pasted", output.getvalue())
            self.assertIn("masked key", output.getvalue())
            self.assertNotIn(fake, output.getvalue())


if __name__ == "__main__":
    unittest.main()
