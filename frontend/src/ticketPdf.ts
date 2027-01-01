import pdfMake from "pdfmake/build/pdfmake";
import fonts from "pdfmake/build/vfs_fonts";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { rub, stamp } from "./ui";
import type { TicketData, TicketSeat } from "./ticketData";

pdfMake.addVirtualFileSystem(fonts);
const blue = "#005ac0";
const muted = "#4a6078";

function section(title: string, text: string): Content {
  return {
    stack: [
      { text: title, color: muted, fontSize: 10, marginBottom: 4 },
      { text, bold: true, fontSize: 13 },
    ],
  };
}
function stop(s: TicketData["from"]): Content {
  return {
    stack: [
      { text: s.day, fontSize: 12, color: muted },
      { text: s.time, bold: true, fontSize: 31, color: blue, marginTop: 4 },
      { text: s.city, fontSize: 18, bold: true, marginBottom: 4 },
      { text: s.address, fontSize: 12 },
    ],
  };
}

function page(d: TicketData, p: TicketSeat, i: number): Content {
  const title = !p.active
    ? "Сведения о поездке"
    : p.ticket
      ? "Билет перевозчика"
      : "Подтверждение брони";
  const status = [p.status || d.state, p.paid && "Оплачено"]
    .filter(Boolean)
    .join("   /   ");
  return {
    pageBreak: i ? "before" : undefined,
    stack: [
      {
        columns: [
          { text: "MARSHRUT", fontSize: 20, bold: true, color: blue },
          {
            text: d.demo ? "Учебный рейс" : "Междугородняя поездка",
            alignment: "right",
            color: muted,
            marginTop: 5,
          },
        ],
        marginBottom: 23,
      },
      { text: title, bold: true, fontSize: 22 },
      {
        text: status,
        color: p.active ? "#006747" : "#964418",
        margin: [0, 6, 0, 12],
        bold: true,
      },
      ...(d.cachedAt
        ? [
            {
              text: "Сохранённая копия от " + stamp(d.cachedAt),
              color: muted,
              marginBottom: 8,
            },
          ]
        : []),
      {
        table: {
          widths: ["*"],
          body: [
            [
              {
                fillColor: "#edf5ff",
                margin: 14,
                stack: [
                  {
                    columns: [
                      stop(d.from),
                      {
                        canvas: [
                          {
                            type: "line",
                            x1: 0,
                            y1: 7,
                            x2: 20,
                            y2: 7,
                            lineWidth: 2,
                            lineColor: blue,
                          },
                          {
                            type: "polyline",
                            points: [
                              { x: 13, y: 0 },
                              { x: 20, y: 7 },
                              { x: 13, y: 14 },
                            ],
                            lineWidth: 2,
                            lineColor: blue,
                          },
                        ],
                        width: 36,
                        marginTop: 28,
                      },
                      stop(d.to),
                    ],
                  },
                  { text: d.timing, color: blue, marginTop: 12, bold: true },
                ],
              },
            ],
          ],
        },
        layout: "noBorders",
      },
      {
        columns: [
          {
            stack: [
              {
                columns: [
                  {
                    stack: [
                      { text: "Место", color: muted },
                      {
                        text: "№ " + p.seat,
                        fontSize: 27,
                        bold: true,
                        color: blue,
                      },
                    ],
                    width: 115,
                  },
                  {
                    stack: [
                      { text: "Код пассажира", color: muted },
                      {
                        text: p.code || "—",
                        fontSize: 27,
                        bold: true,
                        characterSpacing: 1,
                      },
                    ],
                  },
                ],
              },
              { text: d.code ? "Код брони   " + d.code : "", marginTop: 9 },
              { text: p.ticket, marginTop: 5, bold: true },
            ],
          },
          ...(p.active && p.code ? [{ qr: p.code, fit: 86, width: 90 }] : []),
        ],
        margin: [0, 22, 0, 18],
      },
      {
        canvas: [
          {
            type: "line",
            x1: 0,
            x2: 507,
            y1: 0,
            y2: 0,
            lineColor: "#a1b7cf",
            dash: { length: 4, space: 3 },
          },
        ],
      },
      {
        columns: [
          section("Багаж", p.bags),
          section("Стоимость места", rub(p.fare)),
        ],
        columnGap: 24,
        margin: [0, 17, 0, 16],
      },
      {
        columns: [section("Автобус", d.bus), section("Водитель", d.driver)],
        columnGap: 24,
        marginBottom: 16,
      },
      {
        columns: [
          section("Перевозчик", d.carrier),
          section("Диспетчер", d.contact),
        ],
        columnGap: 24,
        marginBottom: 16,
      },
      section("Место посадки", d.from.landmark || d.from.address),
      {
        columns: [
          {
            text: d.online
              ? "Оплачено онлайн"
              : d.confirmed
                ? "К оплате при посадке" +
                  (d.seats.length > 1 ? " за весь заказ" : "")
                : "Стоимость заказа",
            bold: true,
            marginTop: 4,
          },
          { text: rub(d.due), width: "auto", bold: true, fontSize: 18 },
        ],
        marginTop: 20,
      },
      { text: d.notice, color: muted, fontSize: 10, marginTop: 16 },
    ],
  };
}

export async function downloadTicket(data: TicketData) {
  const doc: TDocumentDefinitions = {
    pageSize: "A4",
    pageMargins: [44, 42, 44, 55],
    defaultStyle: { font: "Roboto", fontSize: 12, color: "#14243a" },
    info: { title: "MARSHRUT · " + data.from.city + " - " + data.to.city },
    content: data.seats.map((seat, i) => page(data, seat, i)),
    footer: (n, total) => ({
      columns: [
        { text: "MARSHRUT   /   " + data.from.day },
        { text: n + " / " + total, alignment: "right" },
      ],
      fontSize: 10,
      color: muted,
      margin: [44, 16, 44, 0],
    }),
  };
  await pdfMake
    .createPdf(doc)
    .download("MARSHRUT-" + (data.code || "order") + ".pdf");
}
