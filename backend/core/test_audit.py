"""Дополнительные критерии приёмки MARSHRUT. Только тестовая PostgreSQL."""
from datetime import timedelta
import pytest
from django.utils.timezone import now
from .common import Fault
from .models import Event, Job, Order, Seat, Vehicle
from .public import query, search
from .test_acceptance import act, book, visit, race, env as setup

env = setup
pytestmark = pytest.mark.django_db(transaction=True)


def boarded(t,m,u,bags=0):
    seat=book(t,u,bags=bags)["first"]
    visit(t,m,"arrive")
    visit(t,m,"board",seatId=seat)
    visit(t,m,"close")
    visit(t,m,"depart")
    visit(t,m,"arrive")
    return seat


def test_exit_after_close(env):
    t,_,m,*_,u=env
    sid=boarded(t,m,u,1)
    visit(t,m,"close")
    visit(t,m,"exit",seatId=sid)
    visit(t,m,"bag",seatId=sid)
    visit(t,m,"depart")
    assert Seat.objects.get().state["bag"]


def test_single_extension(env):
    t,_,m,*_,u=env
    sid=boarded(t,m,u)
    act(m,t,"extend",seatId=sid,b=3,price=70000,seat=8,consent=True)
    with pytest.raises(Fault):
        act(m,t,"extend",seatId=sid,b=3,price=70000,seat=9,consent=True)
    assert Order.objects.filter(source="extension").count()==1


def test_undo_board_after_departure(env):
    t,_,m,*_,u=env
    sid=boarded(t,m,u)
    with pytest.raises(Fault):
        visit(t,m,"undo",field="board",seatId=sid,reason="Исправление")


def test_no_show_status(env):
    t,_,m,*_,u=env
    h=book(t,u)
    visit(t,m,"arrive")
    visit(t,m,"close")
    visit(t,m,"absent",seatId=h["first"])
    card=query("orders/"+h["id"],{},u)
    assert card["status"]=="absent" and card["total"]==0


def test_order_path_must_match(env):
    t,_,m,*_,u=env
    one,two=book(t,u),book(t,u,n=8)
    with pytest.raises(Fault):
        act(u,t,"orders/"+one["id"]+"/cancel",seatId=two["first"],reason="Отмена")
    assert Seat.objects.filter(active=True).count()==2


def test_companion_only_own_first(env):
    t,d,m,o,r,u=env
    h=book(t,u,more=[dict(seat=8)])
    two=Seat.objects.get(seat=8)
    two.person=r
    two.save()
    view=query("orders/"+h["id"],{},r)
    assert view.get("first",two.pk)==two.pk


def test_no_stale_decision(env):
    t,_,m,*_,u=env
    h=book(t,u)
    for name in ("А","Б"):
        v=Vehicle.objects.create(carrier=t.carrier,spec={**t.spec["bus"],"features":name,"name":name})
        t.refresh_from_db()
        act(m,t,"replacement",vehicle=v.pk,rev=t.rev)
    with pytest.raises(Fault):
        act(u,t,"decision",seatId=h["first"],new=7,accept=True,rev=4)


def test_empty_device_cannot_ack(env):
    t,d,_,*rest=env
    with pytest.raises(Fault):
        act(d,t,"ack",rev=t.rev,assignment=t.assignment,device="")


def test_assignment_remains_stopped_after_abort(env):
    t,d,m,o,r,u=env
    v=Vehicle.objects.create(carrier=t.carrier,spec={**t.spec["bus"],"name":"Замена"})
    act(m,t,"replacement",vehicle=v.pk,rev=1)
    act(m,t,"assign",driver=r.pk,reason="Передача",rev=2)
    act(m,t,"replacement",abort=True,rev=3)
    with pytest.raises(Fault):
        book(t,u)


def test_stale_dispatch_mark(env):
    t,d,m,*_,u=env
    h=book(t,u)
    with pytest.raises(Fault):
        act(m,t,"sync",kind="paid",seatId=h["first"],rev=1,index=0)


def test_separate_baggage_limits(env):
    t,d,m,o,r,u=env
    for field in ("mass","units"):
        t.refresh_from_db()
        t.spec["bus"].update(mass=90000,units=9)
        t.spec["bus"][field]=10000 if field=="mass" else 1
        t.save()
        results=race(3,lambda i:book(t,[o,r,u][i],n=i+1,bags=1,submit=False))
        assert sum(x=="BAG_LIMIT" for x,_ in results)==2
        win=Seat.objects.get(active=True)
        assert (win.mass,win.units,win.fare)==(10000,1,70000)
        assert Event.objects.filter(kind="holds").count()==Order.objects.count()
        act(win.order.buyer,t,"cancel",seatId=win.id,reason="Повтор")
    assert not Seat.objects.filter(active=True).exists()


def test_expired_on_confirmation(env):
    t,d,m,o,r,u=env
    h=book(t,u,submit=False)
    Order.objects.update(expires=now())
    with pytest.raises(Fault):
        act(u,t,"orders",order=h["id"],people=[])
    book(t,u)
    assert Seat.objects.filter(active=True).count()==1
    assert Event.objects.filter(kind="expired").count()==1


def test_delay_past_midnight(env):
    t,d,m,*_,u=env
    act(m,t,"delay",minutes=540,rev=1)
    day=str(t.day+timedelta(days=1))
    found=search({"from":"Кизляр","to":"Астрахань","date":day},None)
    assert len(found["items"])==2
    nearest=search({"from":"Кизляр","to":"Астрахань","date":str(t.day)},None)
    assert nearest["nearest"]==[day]


def test_driver_removed_closes_new_sales(env):
    t,d,m,o,*_,u=env
    h=book(t,u)
    act(o,t,"company/revoke",carrier=t.carrier_id,id=d.member_set.get().pk)
    with pytest.raises(Fault):
        book(t,u,n=8)
    assert Seat.objects.get(pk=h["first"]).active


def test_group_cargo_and_replay(env):
    t,d,m,o,r,u=env
    args=dict(a=0,b=3,items=[dict(seat=7,bags=1),dict(seat=8,large=1)])
    answer=act(u,t,"holds","lost",**args)
    assert act(u,t,"holds","lost",**args)==answer
    assert answer["total"]==270000
    for a,b in [(0,1),(1,3),(2,3)]:
        with pytest.raises(Fault):
            book(t,r,a,b)
    assert Seat.objects.count()==2 and Order.objects.count()==1
    assert Event.objects.filter(kind="holds").count()==1
    assert not Job.objects.filter(payload__action="confirmed").exists()

