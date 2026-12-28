import { Link } from "react-router-dom";
import { ArrowRightLeft, ChevronRight } from "lucide-react";
import type { Data } from "./net";
import { needsReply, orderLeg } from "./currentOrder";
import { localDate, time, TripName } from "./ui";

export function ReplyLinks({ orders }: { orders: Data[] }) {
  const now = Date.now();
  return (
    <>
      {orders.map((o) => {
        const leg = orderLeg(o, now);
        const seats = leg.seats.filter(needsReply);
        if (!leg.active || !seats.length) return null;
        const start = o.trip.stops[o.a];
        return (
          <Link
            className="reply-link"
            to={"/app/orders/" + o.id + "#replacement"}
            key={o.id}
          >
            <ArrowRightLeft size={20} />
            <span>
              <strong>Замена автобуса · нужен ответ</strong>
              <span>
                <TripName t={{ ...o.trip, a: o.a, b: o.b }} />
              </span>
              <small>
                {localDate(start, o.trip.delay)}, {time(start, o.trip.delay)} ·
                № {seats.map((p) => p.seat).join(", ")}
              </small>
            </span>
            <ChevronRight size={19} />
          </Link>
        );
      })}
    </>
  );
}
