"""Fixed PostgreSQL reads on the booking path. Cache column lists, never rows."""

from functools import cache

from django.db import connection
from django.db.models import JSONField

from .models import Account, Carrier, Order, Seat, Trip


@cache
def projection(model, alias):
    fields = model._meta.concrete_fields
    columns = ", ".join(
        f"{alias}.{connection.ops.quote_name(field.column)}" for field in fields
    )
    names = [field.attname for field in fields]
    json_fields = [
        (i, field) for i, field in enumerate(fields) if isinstance(field, JSONField)
    ]

    def load(row):
        values = list(row[: len(fields)])
        for i, field in json_fields:
            values[i] = field.from_db_value(values[i], None, connection)
        return model.from_db(connection.alias, names, values)

    return columns, load, len(fields)


def lock_account(uid, epoch):
    columns, load, _ = projection(Account, "a")
    with connection.cursor() as cursor:
        cursor.execute(
            f"SELECT {columns} FROM core_account a WHERE a.id = %s AND a.epoch = %s FOR NO KEY UPDATE",
            [uid, epoch],
        )
        row = cursor.fetchone()
    return load(row) if row else None


def lock_trip(tid):
    trips, trip, size = projection(Trip, "t")
    carriers, carrier, _ = projection(Carrier, "c")
    with connection.cursor() as cursor:
        cursor.execute(
            f"SELECT {trips}, {carriers} FROM core_trip t JOIN core_carrier c "
            "ON c.id = t.carrier_id WHERE t.id = %s FOR UPDATE OF t",
            [int(tid)],
        )
        row = cursor.fetchone()
    if not row:
        raise Trip.DoesNotExist
    t = trip(row)
    t.carrier = carrier(row[size:])
    return t


def order_seats(t, order_id):
    seats, seat, ns = projection(Seat, "s")
    orders, order, no = projection(Order, "o")
    buyers, buyer, _ = projection(Account, "a")
    with connection.cursor() as cursor:
        cursor.execute(
            f"SELECT {seats}, {orders}, {buyers} FROM core_seat s "
            "JOIN core_order o ON o.id = s.order_id AND o.trip_id = s.trip_id "
            "JOIN core_account a ON a.id = o.buyer_id "
            "WHERE s.trip_id = %s AND s.order_id = %s ORDER BY s.id",
            [t.pk, str(order_id)],
        )
        rows = cursor.fetchall()
    if not rows:
        raise Order.DoesNotExist
    # Publish all notifications with the same updated order, even for groups.
    o = order(rows[0][ns:])
    o.trip = t
    o.buyer = buyer(rows[0][ns + no :])
    parts = [seat(row) for row in rows]
    for s in parts:
        s.order = o
    return o, parts
