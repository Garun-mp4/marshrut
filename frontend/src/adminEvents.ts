const events: Record<string, string> = {
  driver: "Водитель",
  owner: "Владелец",
  dispatch: "Диспетчер",
  active: "Подтверждён",
  suspended: "Продажи приостановлены",
  pending: "На проверке",
  rejected: "Отклонён",
  waiting: "Ждём квитанцию",
  failed: "Сбой",
  queued: "В очереди",
  paid: "Оплата",
  board: "Посадка",
  exit: "Выход",
  arrive: "Прибытие",
  close: "Закрытие посадки",
  depart: "Выезд",
  delay: "Задержка",
  holds: "Удержание",
  orders: "Бронь",
  cancel: "Отмена",
  ticket: "Билет",
  replacement: "Замена автобуса",
  ack: "Сверка",
  bag: "Багаж",
  assign: "Назначение",
  absent: "Неявка",
  invite: "Приглашение",
  accept: "Принято приглашение",
  contact: "Контакт",
  inspect: "Проверка",
  vehicle: "Машина",
  publish: "Публикация",
  resolve: "Решение",
  apply: "Заявка",
  expired: "Срок истёк",
  blocks: "Блокировка",
  "phone-orders": "Звонок",
  "manifest-receipts": "Квитанция",
  undo: "Исправление",
  revoke: "Отзыв доступа",
  quota: "Квота",
  extend: "Продление",
  settings: "Настройки",
  invoice: "Счёт",
  adjust: "Изменение подписки",
  trial: "Начало пробного периода",
  void: "Отмена счёта",
  transition: "Переход на тариф",
  timeout: "Срок счёта истёк",
  reviews: "Отзыв",
  profile: "Профиль",
  plan: "Обновление тарифа",
  stop: "Новая остановка",
  carrier: "Статус перевозчика",
  pay: "Подтверждение платежа",
  moderate: "Модерация отзыва",
  fallback: "Резервная передача",
  "phone-change": "Смена номера",
  "pin-try": "Проверка PIN",
  pin: "Смена PIN",
  "close-sessions": "Выход на других устройствах",
  photo: "Загрузка фото",
  register: "Регистрация водителя",
  editor: "Права на редактирование",
  appeal: "Пересмотр решения",
  complaint: "Жалоба",
  "manual-decision": "Ответ пассажира",
  decision: "Ответ на замену",
  "traveler-link": "Ссылка на поездку",
  companion: "Приглашение попутчика",
  shifts: "Сверка смены",
  read: "Чтение уведомлений",
  revise: "Изменение графика",
  pause: "Статус расписания",
  extra: "Дополнительный груз",
  point: "Изменение остановки",
  flags: "Ограничения рейса",
  resume: "Открытие продаж",
  withdraw: "Снятие рейса",
  unblock: "Снятие блокировки",
  "return-ticket": "Возврат билета",
  attendance: "Подтверждение поездки",
  survey: "Опрос",
  reply: "Ответ на отзыв",
  waitlist: "Лист ожидания",
};
export function eventGroup(kind: string) {
  if (
    /^(catalogue|subscription)\//.test(kind) ||
    /^(admin|company)\/(invoice|adjust|pay|trial|void)$/.test(kind)
  )
    return "billing";
  if (kind.startsWith("admin/")) return "admin";
  if (kind.startsWith("company/")) return "company";
  if (
    [
      "orders",
      "holds",
      "cancel",
      "reviews",
      "survey",
      "waitlist",
      "phone-orders",
      "attendance",
      "traveler-link",
      "complaint",
      "appeal",
      "return-ticket",
      "decision",
    ].includes(kind.split("/").at(-1)!)
  )
    return "sales";
  if (
    [
      "profile",
      "apply",
      "invite",
      "accept",
      "companion",
      "pin",
      "phone-change",
      "pin-try",
      "close-sessions",
      "driver/register",
      "notices/read",
    ].includes(kind) ||
    kind.startsWith("work/")
  )
    return "profile";
  return "travel";
}
export function eventName(kind: string) {
  if (kind.startsWith("catalogue/"))
    return kind === "catalogue/publish"
      ? "Публикация витрины"
      : kind === "catalogue/save"
        ? "Сохранение черновика"
        : "Отмена черновика";
  const key = kind.split("/").at(-1)!;
  return events[key] || key;
}
