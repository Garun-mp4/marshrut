import { ChevronRight, Ticket } from "lucide-react";
import { Link } from "react-router-dom";
import { type Data } from "./net";
import { localDate, time, TripName, useData } from "./ui";
import { currentOrder } from "./currentOrder";
import { ReplyLinks } from "./ReplyLinks";

export function CurrentTrip() {
  const { data } = useData("orders?active=1", 15000);
  const current = Array.isArray(data) && currentOrder(data);
  if (!current) return null;
  const { order, seats, boarded } = current;
  const { trip, a, b } = order;
  const origin = trip.stops[a];
  const ticket = seats.some((p: Data) => p.ticket);
  return (
    <>
      <ReplyLinks orders={data} />
      <Link
        className="panel stack ticket current-trip"
        to={"/app/orders/" + order.id}
      >
        <span>
          <Ticket size={20} />
          {boarded ? "В салоне" : "Активная поездка"}
        </span>
        <h2>
          <TripName t={{ ...trip, a, b }} />
        </h2>
        <b>
          {localDate(origin, trip.delay)}, {time(origin, trip.delay)}
        </b>
        <div className="row">
          <small>
            {seats.length === 1 ? "Место" : "Места"} №{" "}
            {seats.map((p: Data) => p.seat).join(", ")}
          </small>
          <span>
            {ticket ? "Открыть билет" : "Открыть бронь"}
            <ChevronRight size={17} />
          </span>
        </div>
      </Link>
    </>
  );
}
