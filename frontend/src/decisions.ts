import type { Data } from "./net";

export type Decision = {
  title: string;
  message: string;
  detail?: string;
  accept: string;
  cancel?: string;
  danger?: boolean;
  input?: string;
  inputKey?: "email" | "reason" | "text";
  choices?: string[];
};
export type ActionContext = {
  seat?: number;
  trip?: string;
  ticket?: boolean;
  hold?: boolean;
  autoRelease?: boolean;
  beforeWrite?: () => Promise<string | undefined>;
  label?: string;
};
const amount = (n: number) => (n / 100).toLocaleString("ru") + " ₽";
const roles: Record<string, string> = {
  owner: "Владелец",
  dispatch: "Диспетчер",
  driver: "Водитель",
};
const modes: Record<string, string> = {
  ok: "Приём",
  lost: "Потеря ответа",
  reject: "Отказ",
  delay: "Задержка",
  duplicate: "Повтор квитанции",
};

// All user-initiated writes through useAction go through this list. Unknown
// operations still require a decision. Technical requests and existing review
// screens are the only exceptions.
const reasons: Record<string, string> = {
  inspect: "Основание для просмотра заявки",
  carrier: "Причина изменения статуса",
  moderate: "Причина решения",
  resolve: "Решение и основание",
  fallback: "Причина резервной передачи",
  blocks: "Причина блокировки",
  assign: "Основание и ответственный",
  "manual-decision": "Основание и ответственный",
  resume: "Результат сверки и ответственный",
};

export function decisionFor(
  path: string,
  d: Data,
  context: ActionContext = {},
): Decision | null {
  const question = describe(path, d, context);
  if (!question) return null;
  const op = path.split("/").at(-1)!;
  if (op === "pay" && d.reconcile)
    return {
      ...question,
      input: "Основание и подтверждение поступления",
      inputKey: "reason",
    };
  if (Object.hasOwn(reasons, op) && !d.reason)
    return { ...question, input: reasons[op], inputKey: "reason" };
  if (op === "reply" && !d.text)
    return { ...question, input: "Ответ на отзыв", inputKey: "text" };
  if (op === "traveler-link" && !d.email)
    return { ...question, input: "Почта попутчика", inputKey: "email" };
  return question;
}

function describe(
  path: string,
  d: Data,
  context: ActionContext = {},
): Decision | null {
  if (path === "notices/read")
    return d.id
      ? null
      : {
          title: "Прочитать все уведомления?",
          message:
            "Новые сообщения останутся непрочитанными. Решения по заменам и предложениям не изменятся.",
          accept: "Прочитать все",
        };
  if (path.startsWith("auth/") || path === "holds" || path === "orders")
    return null;
  if (path === "profile" && d.identity === null) return null;
  if (context.autoRelease && d.holdOnly && /^orders\/[^/]+\/cancel$/.test(path))
    return null;
  const op = path.split("/").at(-1)!;
  const seat = context.seat ?? d.items?.[0]?.seat ?? d.seat;
  const label = [
    context.trip || (d.trip ? "Рейс № " + d.trip : ""),
    seat ? "Место № " + seat : "",
    context.label,
  ]
    .filter(Boolean)
    .join(" · ");
  const ask = (
    title: string,
    accept: string,
    message: string,
    danger = false,
    detail?: string,
  ): Decision => ({
    title,
    accept,
    message,
    danger,
    detail: [label, detail].filter(Boolean).join("\n"),
  });
  if (path === "driver/register")
    return ask(
      "Создать панель водителя?",
      "Стать водителем",
      "Пассажиры увидят ваше имя при выборе рейса.",
      false,
      d.name,
    );
  if (op === "payments" || (path === "waitlist" && d.action === "accept"))
    return null;
  if (op === "refunds")
    return ask(
      d.manual
        ? "Передать обращение перевозчику?"
        : d.seats?.length === 1
          ? "Вернуть билет?"
          : "Вернуть выбранные билеты?",
      d.manual ? "Отправить" : "Подтвердить возврат",
      d.manual
        ? "Сотрудник проверит сумму и основание."
        : d.seats?.length === 1
          ? "Билет перестанет действовать, место освободится."
          : "Выбранные билеты перестанут действовать, места освободятся.",
      true,
    );
  if (path === "finance/payouts")
    return ask(
      "Подтвердить вывод?",
      "Вывести",
      amount(d.amount) + " на тестовую карту •••• " + d.last4,
      true,
    );
  if (path === "finance/review")
    return {
      ...ask(
        "Зафиксировать решение?",
        "Подтвердить",
        (d.action === "deny"
          ? "Отказ в возврате. "
          : d.action === "full"
            ? "Полный возврат. "
            : "Частичный возврат. ") + "Решение и основание увидит покупатель.",
        true,
      ),
      input: "Основание решения",
      inputKey: "reason",
    };
  if (path === "finance/recheck" && d.retry)
    return ask(
      "Повторить возврат?",
      "Отправить",
      "Возврат будет повторно передан провайдеру.",
      true,
    );
  if (path === "finance/recheck")
    return ask(
      "Сверить операцию?",
      "Сверить",
      "Запросим результат у провайдера.",
    );
  if (path === "waitlist") {
    const [title, accept, message] = (
      {
        join: [
          "Встать в очередь?",
          "Встать в очередь",
          "Мы сообщим о подходящих местах. На ответ до 5 минут, затем до 10 минут на оформление и оплату.",
        ],
        cancel: [
          "Снять заявку?",
          "Снять заявку",
          "При повторной записи ожидание начнётся заново.",
        ],
        edit: [
          "Изменить заявку?",
          "Изменить",
          "Прежняя заявка будет снята. Новая попадёт в конец очереди.",
        ],
        decline: [
          "Отказаться от предложения?",
          "Отказаться",
          "Места освободятся для других пассажиров.",
        ],
      } as Data
    )[d.action];
    return ask(
      title,
      accept,
      message,
      ["cancel", "decline"].includes(d.action),
      d.summary,
    );
  }
  if (path === "shifts") {
    const [title, accept, effect] = (
      {
        close: [
          "Закрыть смену?",
          "Закрыть смену",
          "Итоги будут зафиксированы. Исправления будут видны отдельно.",
        ],
        submit: [
          "Передать на сверку?",
          "Передать",
          "Диспетчер увидит фактические суммы и ваше пояснение.",
        ],
        approve: [
          "Завершить сверку?",
          "Завершить сверку",
          "Отчёт сохранится с расхождениями и вашим решением.",
        ],
        refund: [
          "Деньги возвращены?",
          "Записать возврат",
          "Подтвердите только фактический возврат. Итог уменьшится.",
        ],
        void: [
          "Отменить отметку оплаты?",
          "Отменить отметку",
          "Это исправление ошибки. Возврата денег не будет.",
        ],
        correct: [
          "Исправить способ?",
          "Исправить",
          "В отчёте сохранятся обе операции.",
        ],
        collect: [
          "Подтвердить оплату?",
          "Учесть оплату",
          "В отчёт добавится принятая сумма.",
        ],
      } as Data
    )[d.action];
    return ask(
      title,
      accept,
      effect,
      ["void", "refund", "close"].includes(d.action),
      [d.summary, d.reason].filter(Boolean).join("\n"),
    );
  }
  const record = d.id ? "№ " + d.id : "";
  switch (op) {
    case "attendance":
      return ask(
        "Подтвердить поездку?",
        "Да, поеду",
        "Водитель увидит, что вы планируете ехать.",
      );
    case "cancel":
      if (context.ticket)
        return {
          ...ask(
            "Запросить возврат?",
            "Запросить возврат",
            "Отмену билета должен подтвердить перевозчик. До решения билет будет ожидать возврата.",
            true,
          ),
          cancel: "Оставить билет",
        };
      if (context.hold)
        return ask(
          "Снять удержание?",
          "Снять удержание",
          "Все места этой брони снова станут доступны для выбора.",
          true,
        );
      return {
        ...ask(
          "Отменить бронь?",
          "Отменить бронь",
          "Выбранное место освободится. Чтобы поехать, придётся забронировать его заново.",
          true,
        ),
        cancel: "Оставить бронь",
      };
    case "complaint":
      return {
        ...ask(
          d.review ? "Пожаловаться на отзыв?" : "Вам отказали в посадке?",
          "Отправить обращение",
          "Передадим описание на проверку. Ответ появится в разделе «Мои обращения».",
        ),
        input: "Опишите ситуацию",
      };
    case "survey":
      return ask(
        "Отправить ответ?",
        "Отправить",
        "После отправки изменить ответ о посадке будет нельзя.",
        false,
        (
          {
            same: "Ехал на своём месте",
            agreed: "Пересел добровольно",
            forced: "Пересадили без согласия",
          } as Data
        )[d.value],
      );
    case "decision":
      return d.accept
        ? ask(
            "Согласиться на замену?",
            "Согласиться",
            "Перевозчик получит согласие на новое место № " + d.new + ".",
          )
        : ask(
            "Отказаться от замены?",
            "Отказаться",
            "Прежняя бронь сохранится. Перевозчик получит ваш отказ.",
            true,
          );
    case "reviews":
      return ask(
        "Отправить отзыв?",
        "Отправить отзыв",
        "Проверьте оценку и текст перед отправкой.",
        false,
        ["Оценка · " + d.score + " из 5", d.text].filter(Boolean).join("\n"),
      );
    case "traveler-link":
    case "companion":
      return ask(
        "Создать приглашение?",
        "Создать ссылку",
        op === "companion"
          ? "По ссылке попутчик сможет заполнить свои данные в течение суток."
          : "По ссылке попутчик получит доступ к своей поездке.",
        false,
        d.email || "",
      );
    case "profile":
      return d.identity
        ? ask(
            "Сохранить данные пассажира?",
            "Сохранить",
            "Эти данные будут подставляться при оформлении билетов.",
            false,
            d.identity.name,
          )
        : ask(
            "Сохранить уведомления?",
            "Сохранить",
            "Новые настройки будут действовать для ваших поездок.",
          );
    case "appeal":
      return ask(
        "Отправить на пересмотр?",
        "Отправить",
        "Обращение " + record + " снова поступит на рассмотрение.",
        false,
        d.text,
      );
    case "apply":
      return ask(
        "Отправить заявку?",
        "Отправить",
        "Сведения о компании и маршруте поступят на проверку.",
        false,
        d.name + "\n" + d.details,
      );
    case "accept":
      return ask(
        "Принять приглашение?",
        "Принять",
        "Приглашение будет использовано для текущего аккаунта.",
        false,
        d.identity?.name,
      );
    case "work":
      if (d.op === "pin")
        return ask(
          "Сменить PIN?",
          "Сменить PIN",
          "Остальные сеансы этого аккаунта завершатся.",
        );
      if (d.op === "close-sessions")
        return ask(
          "Завершить другие сеансы?",
          "Завершить",
          "На остальных устройствах придётся войти заново.",
          true,
        );
      if ("showPhone" in d)
        return ask(
          "Обновить профиль водителя?",
          "Сохранить",
          "Проверьте, какие контакты будут доступны всем посетителям страницы рейса.",
          false,
          [
            d.name,
            d.showPhone ? "Телефон виден" : "Телефон скрыт",
            d.showTelegram ? "Telegram · @" + d.telegram : "Telegram скрыт",
          ]
            .filter(Boolean)
            .join("\n"),
        );
      return ask(
        "Сохранить настройки?",
        "Сохранить",
        d.name
          ? "Данные публичного профиля водителя обновятся."
          : "Настройки событий рейсов изменятся.",
      );
    case "vehicle":
      return ask(
        "Сохранить версию автобуса?",
        "Сохранить",
        "Эту версию можно будет назначать на выезды.",
        false,
        d.spec.name,
      );
    case "publish":
    case "revise":
      return ask(
        op === "publish" ? "Опубликовать рейсы?" : "Обновить шаблон?",
        op === "publish" ? "Опубликовать" : "Обновить",
        "Проверьте даты, маршрут и тарифы в расписании.",
        false,
        context.label ||
          (d.spec.days?.length
            ? [d.spec.from, d.spec.to].join(" — ")
            : d.spec.from),
      );
    case "pause":
      if (typeof d.paused === "boolean") {
        return ask(
          !d.paused ? "Возобновить выезды?" : "Приостановить повторы?",
          !d.paused ? "Возобновить" : "Приостановить",
          !d.paused
            ? "Новые рейсы снова будут создаваться по графику."
            : "Новые выезды по шаблону не появятся. Уже опубликованные рейсы сохранятся.",
          false,
          context.label ? undefined : "Шаблон " + record,
        );
      }
      return ask(
        "Изменить расписание?",
        "Подтвердить",
        "Изменится статус шаблона " + record + ".",
      );
    case "blocks":
      return ask(
        "Закрыть место на 30 минут?",
        "Закрыть место",
        "Пассажиры временно не смогут его забронировать.",
        true,
        d.reason,
      );
    case "unblock":
      return ask(
        "Снять блокировку?",
        "Разблокировать",
        "Место снова станет доступно для бронирования.",
      );
    case "return-ticket":
      return ask(
        "Подтвердить возврат?",
        "Оформить возврат",
        "Билет будет возвращён, а место освободится.",
        true,
      );
    case "extend":
      return ask(
        "Продлить поездку?",
        "Продлить",
        "Убедитесь, что пассажир согласен на доплату " + amount(d.price) + ".",
      );
    case "contact":
      return ask(
        "Открыть контакт пассажира?",
        "Показать",
        "Запрос контакта для сверки будет зарегистрирован.",
      );
    case "delay":
      return ask(
        "Сообщить о задержке?",
        "Сообщить",
        d.minutes
          ? "Время рейса сдвинется на " +
              d.minutes +
              " мин. Пассажиры получат уведомление."
          : "Задержка будет снята. Пассажиры получат уведомление.",
      );
    case "assign":
      return ask(
        "Передать смену?",
        "Передать",
        "Рейс будет назначен другому водителю.",
        false,
        ["Водитель № " + d.driver, d.reason].filter(Boolean).join("\n"),
      );
    case "replacement":
      return d.apply
        ? ask(
            "Перенести пассажиров?",
            "Перенести",
            "Замена автобуса и согласованные места вступят в силу.",
          )
        : d.abort
          ? ask(
              "Отменить проект замены?",
              "Отменить проект",
              "Текущие назначения мест сохранятся.",
              true,
            )
          : ask(
              "Начать замену автобуса?",
              "Начать проверку",
              "Будет создан проект замены с проверкой мест и багажа.",
              false,
              "Автобус № " + d.vehicle,
            );
    case "manual-decision":
      return ask(
        d.accept ? "Записать согласие?" : "Записать отказ?",
        "Записать",
        "Решение пассажира по замене будет сохранено.",
        false,
        d.reason,
      );
    case "resume":
      return ask(
        "Открыть продажи?",
        "Открыть продажи",
        "Бронирование мест снова станет доступно.",
        false,
        d.reason,
      );
    case "flags": {
      const key = ["pause", "offlineSales", "integrationPause"].find(
        (k) => k in d,
      )!;
      const flag = (
        {
          pause: "Пауза продаж",
          offlineSales: "Закрыть в пути",
          integrationPause: "Пауза интеграций",
        } as Data
      )[key];
      return ask(
        "Изменить ограничения?",
        "Применить",
        flag + " · " + (d[key] ? "включить" : "выключить"),
      );
    }
    case "quota":
      return ask(
        "Изменить квоту?",
        "Применить",
        "Места · " +
          d.quota.join(", ") +
          "\nБагаж · " +
          d.units +
          " ед., " +
          d.mass +
          " г",
      );
    case "extra":
      return ask(
        "Учесть груз?",
        "Учесть",
        "На всём маршруте будет занято " + d.units + " ед. багажа.",
      );
    case "point":
      return ask(
        "Изменить остановку?",
        "Изменить",
        "Проверьте новые данные остановки.",
        false,
        [d.address, d.coords, d.landmark].filter(Boolean).join("\n"),
      );
    case "withdraw":
      if (d.cancelBookings)
        return ask(
          "Отменить рейс с бронями?",
          "Отменить рейс",
          "Все брони и билеты будут отменены. Пассажирам придут уведомления. Онлайн-платежи вернутся автоматически. Деньги, принятые при посадке, верните отдельно.",
          true,
          d.summary,
        );
      return ask(
        "Снять рейс?",
        "Снять рейс",
        "Рейс больше не будет доступен пассажирам.",
        true,
      );
    case "inspect":
      return ask(
        "Открыть заявку?",
        "Открыть",
        "Запрос сведений о компании " + record + " будет зарегистрирован.",
        false,
        d.reason,
      );
    case "carrier":
      return ask(
        "Изменить статус перевозчика?",
        (
          {
            active: d.previous === "suspended" ? "Возобновить" : "Одобрить",
            suspended: "Приостановить",
            rejected: "Отклонить",
          } as Data
        )[d.state],
        "Решение по компании " + record + " вступит в силу.",
        d.state !== "active",
        d.reason,
      );
    case "stop":
      return ask(
        "Добавить остановку?",
        "Добавить",
        "Новая точка появится в справочнике.",
        false,
        d.city + " · " + d.address,
      );
    case "invite":
      return ask(
        "Пригласить сотрудника?",
        "Создать ссылку",
        "После принятия приглашения сотрудник получит указанные права.",
        false,
        [
          d.email || "",
          roles[d.role],
          d.editor && "Управление парком и расписанием",
        ]
          .filter(Boolean)
          .join(" · "),
      );
    case "editor":
      return ask(
        "Изменить права сотрудника?",
        d.editor ? "Разрешить" : "Ограничить",
        "Сотрудник " +
          record +
          (d.editor ? " сможет" : " больше не сможет") +
          " менять парк и расписание.",
        !d.editor,
      );
    case "revoke":
      return ask(
        "Отозвать доступ?",
        "Отозвать",
        "Сотрудник " + record + " потеряет доступ к этому кабинету.",
        true,
      );
    case "invoice":
      return ask(
        d.total ? "Выставить учебный счёт?" : "Подтвердить переход?",
        d.total ? "Выставить счёт" : "Подтвердить",
        d.description || "К оплате · " + amount(d.total),
        false,
        d.reason,
      );
    case "trial":
      return ask(
        "Начать пробный период?",
        "Начать",
        d.description + " · отсчёт начнётся сразу.",
      );
    case "adjust":
      return ask(
        "Применить изменения подписки?",
        "Применить",
        d.description,
        true,
      );
    case "void":
      return ask(
        "Отменить счёт № " + d.id + "?",
        "Отменить счёт",
        "Убедитесь, что платёж не внесён. Резерв баланса освободится.",
        true,
      );
    case "pay":
      if (d.reconcile)
        return ask(
          "Поступление проверено?",
          "Зачислить на баланс",
          "Счёт № " +
            d.id +
            " · " +
            amount(d.amount) +
            ". Деньги поступят на баланс подписки компании. Тариф и срок останутся прежними.",
          true,
        );
      return ask(
        "Платёж получен?",
        "Подтвердить платёж",
        "Счёт " + record + " будет отмечен как оплаченный.",
      );
    case "settings":
      return ask(
        "Сохранить условия?",
        "Сохранить",
        d.sms || d.ticket
          ? (d.sms ? "СМС" : "Билетная система") +
              " · " +
              modes[d.sms || d.ticket]
          : "Контакты и способы оплаты будут обновлены.",
      );
    case "moderate":
      return ask(
        d.visible ? "Опубликовать отзыв?" : "Скрыть отзыв?",
        d.visible ? "Опубликовать" : "Скрыть",
        "Изменится видимость отзыва " + record + ".",
        !d.visible,
        d.reason,
      );
    case "reply":
      return ask(
        "Отправить ответ?",
        "Ответить",
        "Проверьте ответ на отзыв " + record + ".",
        false,
        d.text,
      );
    case "resolve":
      return ask(
        "Зафиксировать решение?",
        "Зафиксировать",
        "Обращение " + record + " будет закрыто.",
        false,
        [
          "confirmed" in d &&
            (d.confirmed
              ? "Отказ в посадке подтверждён"
              : "Отказ в посадке не подтверждён"),
          d.reason,
        ]
          .filter(Boolean)
          .join("\n"),
      );
    case "fallback":
      return ask(
        "Использовать резервный канал?",
        "Зафиксировать",
        "Подтвердите, что передали данные по резервному каналу. Операция " +
          record +
          " будет закрыта.",
        false,
        d.reason,
      );
    default:
      return ask(
        "Подтвердить действие?",
        "Подтвердить",
        "Изменения будут сохранены.",
      );
  }
}
