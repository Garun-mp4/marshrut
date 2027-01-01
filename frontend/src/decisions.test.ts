import { expect, it } from "vitest";
import { decisionFor } from "./decisions";

it("различает возврат к схеме, ручное снятие удержания, отмену и возврат билета", () => {
  const path = "orders/67b8d04f-cb2a-44ee-8168-f5f8696ec5af/cancel";
  expect(
    decisionFor(path, { holdOnly: true }, { autoRelease: true }),
  ).toBeNull();
  expect(decisionFor(path, { holdOnly: true }, { hold: true })?.accept).toBe(
    "Снять удержание",
  );
  expect(
    decisionFor("cancel", { reason: "Отмена по звонку" }, { ticket: true })
      ?.accept,
  ).toBe("Запросить возврат");
  expect(decisionFor(path, { reason: "Отмена" })?.accept).toBe(
    "Отменить бронь",
  );
  expect(decisionFor(path, {}, { ticket: true, seat: 2 })).toMatchObject({
    accept: "Запросить возврат",
    detail: "Место № 2",
    danger: true,
  });
});

it("показывает выбранное решение диспетчеру и администратору", () => {
  const path = "admin/resolve";
  expect(decisionFor(path, { confirmed: true })?.detail).toBe(
    "Отказ в посадке подтверждён",
  );
  expect(decisionFor(path, { confirmed: false })?.detail).toBe(
    "Отказ в посадке не подтверждён",
  );
  expect(decisionFor(path, { reason: "Исправлено" })?.detail).toBe(
    "Исправлено",
  );
  expect(decisionFor("company/editor", { id: 5, editor: false })).toMatchObject(
    { danger: true, accept: "Ограничить" },
  );
});

it("запрашивает подтверждение даже для новой операции", () => {
  expect(decisionFor("company/new", {})?.accept).toBe("Подтвердить");
  expect(decisionFor("complaint", { seatId: 1 })?.input).toBeTruthy();
  expect(decisionFor("orders/19/attendance", {}, { seat: 3 })?.detail).toBe(
    "Место № 3",
  );
});

it("не дублирует проверку заказа и не прерывает авторизацию или удержание", () => {
  for (const path of ["auth/login", "auth/register", "holds", "orders"]) {
    expect(decisionFor(path, {})).toBeNull();
  }
});

it("отправляет введённые данные в нужном поле команды", () => {
  for (const path of [
    "admin/resolve",
    "admin/carrier",
    "admin/inspect",
    "admin/moderate",
    "company/fallback",
    "company/resolve",
    "trips/1/assign",
    "trips/1/manual-decision",
    "trips/1/resume",
    "trips/1/blocks",
  ]) {
    const options = decisionFor(path, { id: 1, state: "active" });
    expect(options?.inputKey, path).toBe("reason");
    expect(options?.input, path).toBeTruthy();
    expect(
      decisionFor(path, { id: 1, state: "active", reason: "Указано" })
        ?.inputKey,
    ).toBeUndefined();
  }
  expect(decisionFor("company/reply", { id: 1 })?.inputKey).toBe("text");
  expect(decisionFor("traveler-link", { seatId: 1 })?.inputKey).toBe("email");
});

it("показывает сумму и маску карты без PIN или токена", () => {
  const view = decisionFor(
    "finance/payouts",
    { amount: 12000, last4: "4477", pin: "5839", token: "secret-token" },
    { label: "Перевозчик" },
  );
  expect(view?.message).toContain("120 ₽");
  expect(view?.message).toContain("4477");
  expect(view?.detail).toContain("Перевозчик");
  expect(JSON.stringify(view)).not.toMatch(/5839|secret-token/);
});

it("различает обращение и автоматический возврат", () => {
  const path = "orders/17/refunds";
  expect(decisionFor(path, { manual: true })?.accept).toBe("Отправить");
  expect(decisionFor(path, { manual: false })?.accept).toBe(
    "Подтвердить возврат",
  );
});
