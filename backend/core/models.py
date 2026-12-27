from secrets import token_hex

from django.contrib.postgres.constraints import ExclusionConstraint
from django.contrib.postgres.fields import DateTimeRangeField, IntegerRangeField
from django.db import models as m
from django.utils.timezone import now


def uid():
    return token_hex(16)


def data():
    return m.JSONField(default=dict)


def fk(model, **kwargs):
    return m.ForeignKey(model, on_delete=m.PROTECT, **kwargs)


class Account(m.Model):
    phone = m.CharField(unique=True)
    name = m.CharField(default="")
    profile = m.TextField(default="")
    admin = m.BooleanField(default=False)
    prefs = data()
    pin_hash = m.CharField(default="")
    epoch = m.PositiveIntegerField(default=1)


class Challenge(m.Model):
    id = m.CharField(primary_key=True, default=uid)
    phone = m.CharField()
    address = m.CharField()
    device = m.CharField()
    digest = m.CharField()
    created = m.DateTimeField(default=now)
    attempts = m.IntegerField(default=0)
    used = m.BooleanField(default=False)


class Carrier(m.Model):
    name = m.CharField()
    state = m.CharField(default="pending")
    config = data()
    slots = m.PositiveIntegerField(default=1)
    until = m.DateTimeField(null=True)
    trial = m.DateTimeField(null=True)


class Member(m.Model):
    carrier = fk(Carrier)
    user = fk(Account)
    role = m.CharField()
    active = m.BooleanField(default=True)
    editor = m.BooleanField(default=False)
    workspace = data()

    class Meta:
        unique_together = [("carrier", "user", "role")]


class Invite(m.Model):
    id = m.CharField(primary_key=True, default=uid)
    carrier = fk(Carrier, null=True)
    phone = m.CharField()
    role = m.CharField()
    until = m.DateTimeField()
    used = fk(Account, null=True)
    detail = data()


class DriverPhoto(m.Model):
    id = m.CharField(primary_key=True, default=uid)
    member = fk(Member)
    jpeg = m.TextField()


class Vehicle(m.Model):
    carrier = fk(Carrier)
    spec = data()


class Pattern(m.Model):
    carrier = fk(Carrier)
    spec = data()
    paused = m.BooleanField(default=False)


class Trip(m.Model):
    carrier = fk(Carrier)
    driver = fk(Account)
    vehicle = fk(Vehicle)
    pattern = fk(Pattern, null=True)
    day = m.DateField()
    start = m.DateTimeField()
    end = m.DateTimeField()
    slot = m.IntegerField(default=1)
    spec = data()
    state = data()
    rev = m.IntegerField(default=1)
    assignment = m.IntegerField(default=1)
    device = m.CharField(default="")
    seen = m.DateTimeField(null=True)
    demo = m.BooleanField(default=True)

    class Meta:
        unique_together = [("pattern", "day")]


class Resource(m.Model):
    trip = fk(Trip)
    key = m.CharField()
    period = DateTimeRangeField()

    class Meta:
        constraints = [
            ExclusionConstraint(
                name="no_resource_overlap", expressions=[("key", "="), ("period", "&&")]
            )
        ]


class Order(m.Model):
    id = m.CharField(primary_key=True, default=uid)
    trip = fk(Trip)
    buyer = fk(Account)
    source = m.CharField(default="web")
    created = m.DateTimeField(default=now)
    expires = m.DateTimeField(null=True)
    status = m.CharField(default="hold")
    code = m.CharField(default="")
    detail = data()


class Seat(m.Model):
    order = fk(Order)
    trip = fk(Trip)
    seat = m.PositiveSmallIntegerField()
    span = IntegerRangeField()
    active = m.BooleanField(default=True)
    person = fk(Account, null=True)
    identity = m.TextField(default="")
    code = m.CharField(default="")
    fare = m.PositiveIntegerField(default=0)
    units = m.PositiveIntegerField(default=0)
    mass = m.PositiveIntegerField(default=0)
    state = data()

    class Meta:
        constraints = [
            m.CheckConstraint(
                condition=m.Q(
                    span__startswith__gte=0,
                    span__isempty=False,
                    span__lower_inf=False,
                    span__upper_inf=False,
                    seat__gt=0,
                ),
                name="valid_leg",
            ),
            ExclusionConstraint(
                name="no_double_booking",
                expressions=[("trip", "="), ("seat", "="), ("span", "&&")],
                condition=m.Q(active=True),
            ),
        ]


class Event(m.Model):
    key = m.CharField(unique=True, default=uid)
    digest = m.CharField(default="")
    actor = fk(Account, null=True)
    carrier = fk(Carrier, null=True)
    trip = fk(Trip, null=True)
    at = m.DateTimeField(default=now)
    kind = m.CharField()
    info = data()
    result = data()


class Job(m.Model):
    key = m.CharField(unique=True)
    trip = fk(Trip, null=True)
    carrier = fk(Carrier)
    kind = m.CharField()
    created = m.DateTimeField(default=now)
    due = m.DateTimeField(default=now)
    deadline = m.DateTimeField(null=True)
    state = m.CharField(default="queued")
    attempts = m.PositiveIntegerField(default=0)
    payload = data()
    receipt = m.CharField(default="")


class Review(m.Model):
    seat = m.OneToOneField(Seat, on_delete=m.PROTECT)
    driver = fk(Account)
    score = m.PositiveSmallIntegerField()
    detail = data()
    visible = m.BooleanField(default=False)


class Case(m.Model):
    carrier = fk(Carrier, null=True)
    trip = fk(Trip, null=True)
    author = fk(Account)
    kind = m.CharField()
    detail = data()
    closed = m.BooleanField(default=False)


class Plan(m.Model):
    price = m.PositiveIntegerField(default=150000)
    days = m.PositiveIntegerField(default=60)


class Invoice(m.Model):
    carrier = fk(Carrier)
    slots = m.PositiveIntegerField()
    price = m.PositiveIntegerField()
    created = m.DateTimeField(default=now)
    paid = m.DateTimeField(null=True)


class Directory(m.Model):
    detail = data()
