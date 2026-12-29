from datetime import timedelta

from django.db import migrations


def schedule_existing(apps, schema_editor):
    # A pending one-hour reminder already contains the passenger's own stop
    # time (including delays). The worker rechecks seat and recipient at send.
    jobs = apps.get_model("core", "Job").objects.using(schema_editor.connection.alias)
    pending = jobs.filter(
        key__startswith="remind:", state="queued", payload__action="before"
    )
    batch = []
    for job in pending.iterator(chunk_size=500):
        batch.append(
            jobs.model(
                key=f"remind:{job.payload['seat']}:tripReminder",
                trip_id=job.trip_id,
                carrier_id=job.carrier_id,
                kind="sms",
                due=job.due - timedelta(hours=23),
                payload={
                    **job.payload,
                    "action": "tripReminder",
                    "text": "Вы по-прежнему планируете поездку? Ответьте в билете.",
                },
            )
        )
        if len(batch) == 500:
            jobs.bulk_create(batch, ignore_conflicts=True)
            batch.clear()
    jobs.bulk_create(batch, ignore_conflicts=True)


class Migration(migrations.Migration):
    dependencies = [("core", "0005_single_admin")]
    operations = [migrations.RunPython(schedule_existing, migrations.RunPython.noop)]
