"""Account mail. Plain text and HTML share the same instructions and credential."""

from email.mime.image import MIMEImage
from email.utils import make_msgid
from functools import cache
from pathlib import Path

from django.core.mail import EmailMultiAlternatives
from django.template import Context, Engine

from .common import Fault

ASSETS = Path(__file__).with_name("mail")
LINK_MINUTES = 30
CODE_MINUTES = 10
ACTIONS = {
    "register": (
        "Подтвердите почту",
        "Введите код на сайте MARSHRUT, чтобы завершить регистрацию.",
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


@cache
def resources():
    template = Engine(dirs=[ASSETS]).get_template("access.html")
    return template, (ASSETS / "route.png").read_bytes()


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
            "Никому не сообщайте код. Если вы не отправляли запрос, удалите письмо."
        )
        paragraphs.extend([code, lifetime, safety])
    try:
        template, illustration = resources()
        cid = make_msgid(domain="marshrut.invalid")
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
                    "image": cid[1:-1],
                }
            )
        )
        letter = EmailMultiAlternatives(
            "MARSHRUT · " + title, "\n\n".join(paragraphs), to=[email]
        )
        letter.attach_alternative(html, "text/html")
        letter.mixed_subtype = "related"
        image = MIMEImage(illustration, _subtype="png")
        image["Content-ID"] = cid
        image["Content-Disposition"] = "inline"
        letter.attach(image)
        if letter.send() != 1:
            raise OSError()
    except (OSError, ValueError):
        raise Fault(
            "Не удалось отправить письмо. Повторите через минуту.", "MAIL", 503
        ) from None
