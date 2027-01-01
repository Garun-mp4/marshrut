"""Sandbox only. No database changes or application locks during HTTP calls."""

import base64
import json
import re
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from django.conf import settings

from .common import read


class Uncertain(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def credentials(kind):
    if kind == "payout":
        return settings.YOO_AGENT_ID, settings.YOO_AGENT_KEY
    return settings.YOO_SHOP_ID, settings.YOO_SHOP_KEY


def ready(kind):
    if settings.CHECKOUT == "local":
        return True
    user, key = credentials(kind)
    return user.isdigit() and key.startswith("test_") and len(key) > 10


def request(op):
    kind = op.kind
    url = {"pay": "payments", "refund": "refunds", "payout": "payouts"}[kind]
    amount = {"value": f"{op.amount // 100}.{op.amount % 100:02d}", "currency": "RUB"}
    if op.step == "create":
        body = dict(amount=amount, description="MARSHRUT " + op.id)
        if kind == "pay":
            body.update(
                capture=False,
                payment_method_data={"type": "bank_card"},
                confirmation={
                    "type": "redirect",
                    "return_url": settings.MR_SITE_URL + "/app/orders/" + op.order_id,
                },
                metadata={"order_id": op.order_id, "operation": op.id},
            )
        elif kind == "refund":
            body.update(payment_id=op.detail["paymentRef"])
        else:
            body.update(
                payout_token=read(op.detail["token"])["id"],
                metadata={"operation": op.id},
            )
    else:
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", op.external):
            raise Uncertain()
        url += "/" + op.external
        body = None
        if op.step in ("capture", "cancel"):
            url += "/" + op.step
            body = {"amount": amount} if op.step == "capture" else {}
    return url, body


def send(op):
    if op.mode != settings.CHECKOUT or not ready(op.kind):
        raise Uncertain()
    if op.mode == "local":
        status = "succeeded"
        if op.kind == "pay":
            status = {
                "create": "waiting_for_capture",
                "cancel": "canceled",
                "capture": "succeeded",
            }[op.step]
            if op.detail.get("decline") and op.step == "create":
                status = "canceled"
        return dict(id="test-" + op.pk, status=status)
    url, body = request(op)
    user, key = credentials(op.kind)
    auth = base64.b64encode(f"{user}:{key}".encode()).decode()
    req = Request(
        "https://api.yookassa.ru/v3/" + url,
        data=json.dumps(body).encode() if body is not None else None,
        headers={
            "Authorization": "Basic " + auth,
            "Content-Type": "application/json",
            "Idempotence-Key": op.pk + "-" + op.step,
        },
    )
    try:
        with build_opener(NoRedirect).open(req, timeout=8) as response:
            result = json.load(response)
    except HTTPError as exc:
        # Never interpret a lost/ambiguous response as an unsuccessful transfer.
        if exc.code in (400, 401, 403, 422) and op.step == "create":
            return {"status": "rejected", "id": ""}
        raise Uncertain() from exc
    amount = result["amount"]
    if (
        result.get("test", op.kind == "refund") is not True
        or amount["currency"] != "RUB"
        or amount["value"] != f"{op.amount // 100}.{op.amount % 100:02d}"
        or not result.get("id")
        or (op.external and result["id"] != op.external)
        or (op.kind == "refund" and result.get("payment_id") != op.detail["paymentRef"])
        or (
            op.kind in ("pay", "payout")
            and result.get("metadata", {}).get("operation") != op.pk
        )
        or (
            op.kind == "pay"
            and (
                result.get("metadata", {}).get("order_id") != op.order_id
                or str(result.get("recipient", {}).get("account_id")) != user
            )
        )
        or (
            op.kind == "payout"
            and result["status"] == "succeeded"
            and result.get("payout_destination", {}).get("card", {}).get("last4")
            != op.detail["last4"]
        )
    ):
        raise Uncertain()
    return result
