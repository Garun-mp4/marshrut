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
    phone = m.CharField(unique=True, null=True)
    contact = m.TextField(default="")
    email = m.EmailField(null=True)
    verified_at = m.DateTimeField(null=True)
    password = m.CharField(default="", max_length=256)
    name = m.CharField(default="")
    profile = m.TextField(default="")
    admin = m.BooleanField(default=False)
    prefs = data()
    pin_hash = m.CharField(default="")
    epoch = m.PositiveIntegerField(default=1)

    @property
    def has_staff_pin(self):
        return bool(
            self.admin or self.pin_hash or self.member_set.filter(active=True).exists()
        )

    class Meta:
        constraints = [
            m.UniqueConstraint(m.functions.Lower("email"), name="account_email_ci"),
            m.UniqueConstraint(
                fields=["admin"], condition=m.Q(admin=True), name="one_platform_admin"
            ),
        ]


class MailAction(m.Model):
    # Only the digest is stored. One outstanding request per subject and purpose.
    scope = m.CharField(unique=True)
    fingerprint = m.CharField(unique=True)
    purpose = m.CharField()
    account = fk(Account, null=True)
    epoch = m.PositiveIntegerField(default=0)
    email = m.EmailField()
    name = m.CharField(default="")
    password = m.CharField(default="")
    context = data()
    expires = m.DateTimeField()


class AuthLimit(m.Model):
    bucket = m.CharField(unique=True)
    until = m.DateTimeField(db_index=True)
    hits = m.PositiveIntegerField(default=0)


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
    billing = data()
    balance = m.PositiveBigIntegerField(default=0)
    billing_revision = m.PositiveBigIntegerField(default=0)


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
    phone = m.CharField(default="")
    recipient = fk(Account, null=True, related_name="invitations")
    email = m.EmailField(default="")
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


class Catalogue(m.Model):
    """Single published document and a separately saved work in progress."""

    published = data()
    draft = data()
    revision = m.PositiveBigIntegerField(default=0)
    generation = m.PositiveBigIntegerField(default=0)


class TariffVersion(m.Model):
    tariff = m.CharField(db_index=True)
    generation = m.PositiveBigIntegerField()
    terms = data()
    created = m.DateTimeField(default=now)

    class Meta:
        constraints = [
            m.UniqueConstraint(fields=["tariff", "generation"], name="tariff_version")
        ]


class Invoice(m.Model):
    carrier = fk(Carrier)
    slots = m.PositiveIntegerField()
    price = m.PositiveBigIntegerField()
    detail = data()
    expires = m.DateTimeField(null=True)
    cancelled = m.DateTimeField(null=True)
    created = m.DateTimeField(default=now)
    paid = m.DateTimeField(null=True)


class Directory(m.Model):
    detail = data()


class Notice(m.Model):
    recipient = fk(Account)
    trip = fk(Trip)
    order = fk(Order, null=True)
    seat = fk(Seat, null=True)
    source = m.CharField()
    kind = m.CharField()
    at = m.DateTimeField(default=now)
    read_at = m.DateTimeField(null=True)
    actionable = m.BooleanField(default=False)
    resolution = m.CharField(default="")
    snapshot = data()

    class Meta:
        constraints = [
            m.UniqueConstraint(fields=["recipient", "source"], name="one_delivery")
        ]
        indexes = [
            m.Index(fields=["recipient", "-id"]),
            m.Index(
                fields=["recipient", "-id"],
                condition=m.Q(read_at=None),
                name="unread_feed",
            ),
            m.Index(
                fields=["recipient", "-id"],
                condition=m.Q(actionable=True),
                name="answer_feed",
            ),
        ]


class Request(m.Model):
    user = fk(Account)
    trip = fk(Trip)
    a = m.PositiveSmallIntegerField()
    b = m.PositiveSmallIntegerField()
    count = m.PositiveSmallIntegerField()
    together = m.BooleanField()
    bags = m.PositiveSmallIntegerField()
    large = m.PositiveSmallIntegerField()
    estimate = m.PositiveBigIntegerField()
    created = m.DateTimeField(default=now)
    state = m.CharField(default="queued")
    reason = m.CharField(default="")

    class Meta:
        constraints = [
            m.UniqueConstraint(
                fields=["user", "trip", "a", "b", "count", "together", "bags", "large"],
                condition=m.Q(state__in=["queued", "offered"]),
                name="one_live_request",
            ),
            m.CheckConstraint(
                condition=m.Q(b__gt=m.F("a"), count__range=(1, 16)),
                name="valid_request",
            ),
        ]
        indexes = [
            m.Index(fields=["trip", "state", "created", "id"]),
            m.Index(fields=["user", "-id"]),
        ]


class Proposal(m.Model):
    request = m.OneToOneField(Request, on_delete=m.PROTECT)
    order = m.OneToOneField(Order, on_delete=m.PROTECT)
    created = m.DateTimeField(default=now)
    until = m.DateTimeField()
    state = m.CharField(default="open")
    ended = m.DateTimeField(null=True)
    detail = data()


class Shift(m.Model):
    driver = fk(Account)
    carrier = fk(Carrier)
    started = m.DateTimeField(default=now)
    status = m.CharField(default="open")
    closed = m.DateTimeField(null=True)
    closed_by = fk(Account, null=True, related_name="settled")
    report = data()

    class Meta:
        constraints = [
            m.UniqueConstraint(
                fields=["driver", "carrier"],
                condition=m.Q(closed=None),
                name="one_shift",
            )
        ]
        indexes = [
            m.Index(fields=["carrier", "-id"]),
            m.Index(fields=["driver", "-id"]),
        ]


class Duty(m.Model):
    shift = fk(Shift)
    trip = fk(Trip)
    assignment = m.PositiveIntegerField()
    started = m.DateTimeField(default=now)
    ended = m.DateTimeField(null=True)
    handover = m.BooleanField(default=False)
    methods = m.JSONField(default=list)

    class Meta:
        unique_together = [("trip", "assignment")]


class Charge(m.Model):
    duty = fk(Duty)
    seat = m.OneToOneField(Seat, on_delete=m.PROTECT)
    fare = m.PositiveIntegerField()
    method = m.CharField(default="")
    balance = m.PositiveIntegerField(default=0)
    version = m.PositiveIntegerField(default=1)


class Movement(m.Model):
    charge = fk(Charge)
    author = fk(Account, null=True)
    kind = m.CharField()
    method = m.CharField()
    amount = m.IntegerField()
    source = m.CharField()
    at = m.DateTimeField(default=now, null=True)
    reason = m.CharField(default="")
    detail = data()


class BookingLimit(m.Model):
    trip = fk(Trip)
    buyer = fk(Account)
    missed = m.PositiveSmallIntegerField(default=0)
    until = m.DateTimeField(null=True)

    class Meta:
        unique_together = [("trip", "buyer")]


class Transfer(m.Model):
    """Durable payment attempt, refund or withdrawal. A leased row is also the outbox."""

    id = m.CharField(primary_key=True, default=uid)
    carrier = fk(Carrier)
    actor = fk(Account)
    order = fk(Order, null=True)
    kind = m.CharField()
    amount = m.PositiveBigIntegerField()
    mode = m.CharField()
    status = m.CharField()
    step = m.CharField(default="create")
    external = m.CharField(default="")
    detail = data()
    created = m.DateTimeField(default=now)
    sent = m.DateTimeField(null=True)
    due = m.DateTimeField(default=now, db_index=True)
    lease = m.CharField(default="")
    updated = m.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            m.UniqueConstraint(
                fields=["order"],
                condition=m.Q(kind="pay", status="done"),
                name="one_capture",
            ),
            m.UniqueConstraint(
                fields=["order"],
                condition=m.Q(
                    kind="pay",
                    status__in=["queued", "open", "waiting", "capture", "unknown"],
                ),
                name="one_payment_attempt",
            ),
            m.UniqueConstraint(
                fields=["kind", "mode", "external"],
                condition=~m.Q(external=""),
                name="provider_reference",
            ),
            m.CheckConstraint(condition=m.Q(amount__gt=0), name="positive_transfer"),
        ]


class Posting(m.Model):
    """Immutable pair of accounts. One row moves the same amount between both."""

    key = m.CharField(unique=True)
    carrier = fk(Carrier)
    transfer = fk(Transfer)
    seat = fk(Seat, null=True)
    debit = m.CharField()
    credit = m.CharField()
    amount = m.PositiveBigIntegerField()
    at = m.DateTimeField(default=now)
    reason = m.CharField()

    class Meta:
        constraints = [
            m.CheckConstraint(
                condition=m.Q(amount__gt=0) & ~m.Q(debit=m.F("credit")),
                name="valid_posting",
            )
        ]
        indexes = [m.Index(fields=["carrier", "-id"])]


class Cutover(m.Model):
    key = m.CharField(primary_key=True)
    at = m.DateTimeField(default=now)
    counts = data()
