"""Account mail. Plain text and HTML share the same instructions and credential."""

from email.mime.image import MIMEImage
from email.utils import parseaddr
from functools import cache
from pathlib import Path
from uuid import uuid4

from django.core.mail import EmailMultiAlternatives
from django.template import Context, Engine

from .common import Fault

ASSETS = Path(__file__).with_name("mail")
LINK_MINUTES = 30
CODE_MINUTES = 10
ACTIONS = {
    "register": (
        "Подтвердите почту",
        "Введите этот код на сайте MARSHRUT, чтобы завершить регистрацию.",
        None,
    ),
    "activate": (
        "Активируйте аккаунт",
        "Придумайте пароль на сайте MARSHRUT. Затем вы сможете входить по почте и паролю.",
        "Задать пароль",
    ),
    "reset": (
        "Восстановите доступ",
        "Введите код на сайте MARSHRUT, чтобы задать новый пароль.",
        None,
    ),
    "email": (
        "Подтвердите новую почту",
        "Введите код на сайте MARSHRUT, чтобы подтвердить новый адрес для входа.",
        None,
    ),
}


class AccountEmail(EmailMultiAlternatives):
    mixed_subtype = "related"

    def message(self):
        msg = super().message()
        # RFC 2387: type names the root part containing both text and HTML.
        msg.set_param("type", "multipart/alternative")
        return msg


@cache
def resources():
    template = Engine(dirs=[ASSETS]).get_template("access.html")
    return template, {
        name: (ASSETS / f"{name}.png").read_bytes()
        for name in ("logo", "clock", "shield")
    }


def send(email, title, message, *, button=None, link=None, code=None):
    lifetime = f"Одноразовая ссылка действует {LINK_MINUTES} минут."
    safety = (
        "Если вы не запрашивали ссылку, удалите письмо. Никому не передавайте ссылку."
    )
    paragraphs = [title, message]
    if link:
        paragraphs.extend([f"{button}\n{link}", lifetime, safety])
    elif code:
        lifetime = f"Код действует {CODE_MINUTES} минут."
        safety = (
            "Никому не сообщайте код.\nЕсли вы не отправляли запрос, удалите письмо."
        )
        paragraphs.extend([code, lifetime, safety])
    try:
        template, assets = resources()
        icons = ("logo", "clock", "shield") if code or link else ("logo",)
        subject = f"{title} в MARSHRUT" if code else f"MARSHRUT · {title}"
        letter = AccountEmail(subject, "\n\n".join(paragraphs), to=[email])
        # Do not expose the machine's local hostname or process ID in email.
        domain = parseaddr(letter.from_email)[1].rsplit("@", 1)[-1]
        letter.extra_headers["Message-ID"] = f"<{uuid4().hex}@{domain}>"
        images = {name: f"{uuid4().hex}@{domain}" for name in icons}
        html = template.render(
            Context(
                {
                    "title": title,
                    "message": message,
                    "button": button,
                    "code": code,
                    "link": link,
                    "lifetime": lifetime,
                    "safety": safety,
                    "images": images,
                }
            )
        )
        letter.attach_alternative(html, "text/html")
        for name, cid in images.items():
            image = MIMEImage(assets[name], _subtype="png")
            image["Content-ID"] = f"<{cid}>"
            image["Content-Disposition"] = "inline"
            letter.attach(image)
        if letter.send() != 1:
            raise OSError()
    except (OSError, ValueError):
        raise Fault(
            "Не удалось отправить письмо. Повторите через минуту.", "MAIL", 503
        ) from None
