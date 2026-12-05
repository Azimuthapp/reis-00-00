"""Bundle the playable desktop edition with all illustrations for offline use."""

import base64
import re
from pathlib import Path


root = Path(__file__).resolve().parent


def source(name):
    return (root / name).read_text(encoding="utf-8-sig")


def embedded_image(match):
    data = (root / match.group()).read_bytes()
    return "data:image/" + ("png" if match.group().endswith(".png") else "webp") + ";base64," + base64.b64encode(data).decode("ascii")


page = source("index.html")
page = page.replace('<link rel="stylesheet" href="style.css">',
                    "<style>" + source("style.css") + "</style>")
page = re.sub(r'<script src="([\w-]+\.js)"></script>',
              lambda match: "<script>" + source(match[1]) + "</script>", page)
page = re.sub(r'assets/[\w-]+\.(?:webp|png)', embedded_image, page)
(root / "Reis-00-00.html").write_text(page, encoding="utf-8")
