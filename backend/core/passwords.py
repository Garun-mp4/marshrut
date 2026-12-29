import json
import re
import unicodedata
from pathlib import Path

from .common import check

WEAK = set(json.loads(Path(__file__).with_name("weak.json").read_text(encoding="utf8")))


def allowed(value):
    if not isinstance(value, str) or not 8 <= len(value) <= 256:
        return False
    categories = {unicodedata.category(c) for c in value}
    if not (
        "Lu" in categories
        and "Nd" in categories
        and any(c[0] in "PS" for c in categories)
    ):
        return False
    word = value.lower().strip()
    stem = re.sub(r"^[^a-zа-яё]+|[^a-zа-яё]+$", "", word)
    plain = re.sub(r"^[^a-zа-яё0-9]+|[^a-zа-яё0-9]+$", "", word)
    return not (
        stem in WEAK
        or plain in WEAK
        or re.fullmatch(r"(.{1,8})\1{1,}", word, re.S)
        or re.fullmatch(r"(.)\1{4,}", stem)
    )


def new_hash(d):
    from django.contrib.auth.hashers import make_password

    check(
        allowed(d["password"]),
        "Проверьте требования и выберите менее предсказуемый пароль",
    )
    check(d["password"] == d["repeat"], "Пароли не совпадают")
    return make_password(d["password"])
