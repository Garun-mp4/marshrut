import secrets
from datetime import timedelta

from core.booking import reserve
from core.models import Account, Carrier, Directory, Member, Plan, Trip
from core.schedule import publish, vehicle
from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.timezone import localdate


class Command(BaseCommand):
    def add_arguments(self, parser):
        parser.add_argument("--reset", action="store_true")

    def handle(self, reset, **kwargs):
        if (
            settings.DATABASES["default"]["NAME"] != "marshrut_demo"
            or Trip.objects.filter(demo=False).exists()
        ):
            raise CommandError("Только учебная база")
        if reset:
            call_command("flush", interactive=False)
        if not Carrier.objects.exists():
            seed()
        # Upgrade existing demo installations without resetting any trips.
        with transaction.atomic():
            admin = Account.objects.select_for_update().get(admin=True)
            if not admin.pin_hash:
                path = settings.LOCAL / "admin-pin.txt"
                pin = str(secrets.randbelow(90000000) + 10000000)
                path.write_text(pin, encoding="ascii")
                path.chmod(0o600)
                admin.pin_hash = make_password(pin)
                admin.epoch += 1
                admin.save(update_fields=["pin_hash", "epoch"])


@transaction.atomic
def seed():
    Plan.objects.create()
    users = [
        Account.objects.create(name=name, phone=f"7000000000{i}", admin=i == 5)
        for i, name in enumerate(
            [
                "Руслан",
                "Тимур",
                "Артём",
                "Леонид",
                "Елена",
                "Администратор",
                "Самир",
                "Олег",
                "Саид",
                "Алина",
            ]
        )
    ]
    directory = []
    for city, addr, land, coords in [
        (
            "Астрахань",
            "Вокзальная площадь, 1",
            "Синий навес у главного входа",
            "46.363,48.056",
        ),
        ("Кизляр", "Привокзальная площадь, 2", "Павильон у парковки", "43.845,46.714"),
        ("Махачкала", "Северная станция, 3", "У синего навеса", "42.984,47.48"),
        ("Кизляр", "Улица Мира, 4", "Остановка напротив сквера", "43.84,46.71"),
    ]:
        entry = Directory.objects.create(
            detail=dict(
                city=city,
                address=addr,
                landmark=land,
                coords=coords,
                zone="Europe/Astrakhan" if city == "Астрахань" else "Europe/Moscow",
            )
        )
        directory.append(entry.pk)
    for j, name in enumerate(["Северный берег", "Каспийский путь"]):
        c = Carrier.objects.create(
            name=name,
            state="active",
            slots=4,
            config=dict(
                contact="+7 000 000-00-03",
                payments="Наличные или карта",
                sms="ok",
                ticket="ok",
            ),
        )
        for i, role in [(2, "driver"), (1, "driver"), (3, "dispatch"), (4, "owner")]:
            Member.objects.create(
                carrier=c, user=users[i + 5 * j], role=role, editor=i == 2
            )
        buses = []
        for k, layout in enumerate(
            [
                [
                    [1, 2, -1, 3],
                    [4, 5, -1, 6],
                    [7, 8, -1, 9],
                    [10, 11, -1, 12],
                    [13, 14, 15, 16],
                ],
                [[1, 2, -1, 3], [4, 5, -1, 6], [7, 8, 9, 10]],
                [[1, -1, 2], [3, -1, 4], [5, 6, 7]],
                [[1, 2, -1, 3, 4], [5, 6, -1, 7, 8], [9, 10, 11, 12, 13]],
            ]
        ):
            ns = [n for row in layout for n in row if n > 0]
            buses.append(
                vehicle(
                    c,
                    dict(
                        rows=layout,
                        quota=ns[:-1],
                        count=len(ns),
                        features="Кондиционер · USB",
                        name=["Стандарт", "Компакт", "Мини", "Комфорт"][k]
                        + f" · М{100 + j * 10 + k}РТ",
                        units=12 if not k else 3,
                        mass=160000 if not k else 40000,
                        bagPrice=15000,
                    ),
                )
            )

        def stop(id, time, offset=0):
            return dict(id=directory[id - 1], time=time, offset=offset)

        for day in range(8):
            for r in range(3 if not j else 2):
                if r == 0:
                    points = [
                        stop(1, "09:30" if not j else "11:15"),
                        stop(2, "13:20" if not j else "15:20"),
                    ]
                elif r == 1:
                    points = [
                        stop(2, "16:10" if not j else "17:15"),
                        stop(1, "22:00" if not j else "23:00"),
                    ]
                else:
                    points = [
                        stop(3, "12:00"),
                        stop(2, "15:30"),
                        stop(4, "15:50"),
                        stop(1, "21:40"),
                    ]
                fares = (
                    {"0-1": 145000 + j * 15000}
                    if r < 2
                    else {"0-1": 90000, "1-3": 135000, "2-3": 135000, "0-3": 220000}
                )
                t = publish(
                    c,
                    dict(
                        seed=True,
                        stops=points,
                        fares=fares,
                        vehicle=buses[0 if r < 2 else 3].pk,
                        driver=users[(2 if r < 2 else 1) + j * 5].pk,
                    ),
                    localdate() + timedelta(days=day),
                )
                for n in [3, 5, 12] if r < 2 else [7]:
                    reserve(
                        t,
                        t.driver,
                        dict(
                            a=0,
                            b=1,
                            items=[dict(seat=n, bags=int(n == 3))],
                            name="Пример",
                            phone="70000000000",
                        ),
                        "phone",
                    )
