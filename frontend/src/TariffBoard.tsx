import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  GripVertical,
  Plus,
  Star,
  Copy,
  Archive,
  Eye,
  Gift,
} from "lucide-react";
import { Button, Feedback, Sheet, Panel, rub, useDecision } from "./design";
import { api, requestId, type Data } from "./net";
import {
  Compare,
  RateCard,
  functions,
  type Rate,
  type Catalogue,
  type Storefront,
  type Feature,
} from "./Tariffs";
import { policies, TariffEditor, TrialEditor } from "./TariffEditor";

const fresh = (): Rate => ({
  id: requestId(),
  name: "",
  description: "",
  level: 1,
  base: 0,
  included: 0,
  extra: 0,
  limit: 100,
  features: Object.keys(functions) as Feature[],
  archive: "",
  mode: "renew",
  start: "",
  version: 0,
});
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function changes(doc: Storefront, source: Storefront, carriers: Data[]) {
  const rows: string[] = [];
  const touched = new Set<number>();
  for (const p of doc.plans) {
    const old = source.plans.find((x) => x.id === p.id);
    if (!old) {
      rows.push("Новый тариф · " + p.name);
      continue;
    }
    if (same(p, old)) continue;
    const info =
      p.archive !== old.archive
        ? p.archive === "stop"
          ? "архив без продления"
          : p.archive
            ? "архив с продлением"
            : "восстановление"
        : policies[p.mode] + (p.start ? " · " + p.start : "");
    const list = carriers.filter((x) => x.subscription?.plan?.id === p.id);
    list.forEach((x) => touched.add(x.id));
    const details = [
      old.base !== p.base && "пакет " + rub(old.base) + " → " + rub(p.base),
      old.extra !== p.extra && "слот " + rub(old.extra) + " → " + rub(p.extra),
      old.limit !== p.limit && "лимит " + old.limit + " → " + p.limit,
      old.included !== p.included &&
        "включено " + old.included + " → " + p.included,
      old.level !== p.level && "уровень " + old.level + " → " + p.level,
      ...old.features
        .filter((f) => !p.features.includes(f))
        .map((f) => "− " + functions[f]),
      ...p.features
        .filter((f) => !old.features.includes(f))
        .map((f) => "+ " + functions[f]),
    ].filter(Boolean);
    rows.push(
      [p.name, ...details, info, "компаний на тарифе " + list.length].join(
        " · ",
      ),
    );
  }
  if (!same(doc.trial, source.trial)) rows.push("Новые пробные условия");
  if (doc.featured !== source.featured)
    rows.push(
      "Выделение · " +
        (doc.plans.find((p) => p.id === doc.featured)?.name || "снято"),
    );
  const order = (x: Storefront) =>
    x.plans.filter((p) => !p.archive).map((p) => p.id);
  if (!same(order(doc), order(source)))
    rows.push(
      "Порядок · " +
        doc.plans
          .filter((p) => !p.archive)
          .map((p) => p.name)
          .join(" → "),
    );
  return [
    ...rows,
    "Всего компаний на изменённых тарифах · " + touched.size,
  ].join("\n");
}

export function TariffBoard({
  cat,
  carriers,
}: {
  cat: Catalogue;
  carriers: Data[];
}) {
  const client = useQueryClient(),
    ask = useDecision();
  const [saved, setSaved] = useState(cat),
    [local, setLocal] = useState<Storefront | null>(null);
  const [editing, edit] = useState<Rate>(),
    [trial, showTrial] = useState(false),
    [archive, choose] = useState<Rate>();
  const [preview, view] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [status, say] = useState("");
  const [dragging, setDragging] = useState(false);
  const grid = useRef<HTMLDivElement>(null),
    cancelDrag = useRef<() => void>(() => {}),
    pending = useRef(false);
  const doc = local || saved.draft || saved.published;
  const list = doc.plans.filter((p) => !p.archive),
    hidden = doc.plans.filter((p) => p.archive);
  const conflict = cat.revision > saved.revision;
  const frozen = busy || conflict || !!local;
  const trialPlan = list.find((p) => p.id === doc.trial.plan);
  useEffect(() => {
    if (
      !busy &&
      !local &&
      !editing &&
      !trial &&
      !archive &&
      !dragging &&
      !saved.draft &&
      (conflict || (cat.revision === saved.revision && cat !== saved))
    )
      setSaved(cat);
  }, [cat, busy, local, editing, trial, archive, dragging, saved, conflict]);
  useEffect(() => () => cancelDrag.current(), []);
  async function write(
    action: "save" | "publish" | "discard",
    document?: Storefront,
    base = saved,
  ) {
    if (pending.current) return;
    pending.current = true;
    wait(true);
    fail("");
    say("");
    if (document) setLocal(document);
    try {
      const result = await api("admin/plan", {
        action,
        document,
        revision: base.revision,
      });
      setSaved({
        ...base,
        ...result,
        published: action === "publish" ? base.draft! : base.published,
        draft: document || null,
      });
      setLocal(null);
      say(
        action === "save"
          ? "Черновик сохранён"
          : action === "publish"
            ? "Витрина опубликована"
            : "Изменения отменены",
      );
      await client.invalidateQueries();
    } catch (err: any) {
      fail(err.message);
      await client.invalidateQueries();
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  function save(patch: Partial<Storefront>) {
    return write("save", { ...doc, ...patch });
  }
  function put(p: Rate) {
    const exists = doc.plans.some((x) => x.id === p.id);
    const plans = exists
      ? doc.plans.map((x) => (x.id === p.id ? p : x))
      : [...doc.plans, p];
    edit(undefined);
    choose(undefined);
    void save({
      plans,
      featured: p.archive && doc.featured === p.id ? "" : doc.featured,
    });
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= list.length || frozen) return;
    const order = list.slice();
    const [item] = order.splice(from, 1);
    order.splice(to, 0, item);
    void save({ plans: [...order, ...hidden] }).then(() =>
      grid.current
        ?.querySelectorAll<HTMLButtonElement>(".rate-grip")
        [to]?.focus({ preventScroll: true }),
    );
  }
  function start(e: PointerEvent<HTMLButtonElement>, i: number) {
    if (e.button !== 0 || frozen || dragging) return;
    const handle = e.currentTarget,
      items = Array.from(grid.current!.children) as HTMLElement[];
    const card = items[i],
      rect = card.getBoundingClientRect();
    const positions = items.map((item) => item.getBoundingClientRect());
    const scrollTop = window.scrollY;
    const ghost = card.cloneNode(true) as HTMLElement;
    ghost.inert = true;
    Object.assign(ghost.style, {
      width: rect.width + "px",
      height: rect.height + "px",
      left: rect.left + "px",
      top: rect.top + "px",
    });
    ghost.classList.add("rate-ghost");
    document.body.append(ghost);
    grid.current!.classList.add("rate-dragging");
    card.classList.add("rate-moving");
    setDragging(true);
    handle.setPointerCapture(e.pointerId);
    let dest = i,
      frame = 0,
      x = e.clientX,
      y = e.clientY;
    function paint() {
      const scroll = y < 65 ? -12 : y > innerHeight - 65 ? 12 : 0;
      if (scroll) window.scrollBy(0, scroll);
      ghost.style.transform =
        "translate(" +
        (x - e.clientX) +
        "px," +
        (y - e.clientY) +
        "px) rotate(-2deg)";
      let min = Infinity;
      positions.forEach((r, k) => {
        const distance = Math.hypot(
          x - r.left - r.width / 2,
          y - r.top + window.scrollY - scrollTop - r.height / 2,
        );
        if (distance < min) {
          min = distance;
          dest = k;
        }
      });
      items.forEach((item, k) => {
        const target =
          k === i
            ? dest
            : k > i && k <= dest
              ? k - 1
              : k < i && k >= dest
                ? k + 1
                : k;
        const dx = positions[target].left - positions[k].left;
        const dy = positions[target].top - positions[k].top;
        item.style.translate = dx + "px " + dy + "px";
        item.classList.toggle("rate-before", i === k && dest < i);
        item.classList.toggle("rate-after", i === k && dest > i);
      });
      frame = requestAnimationFrame(paint);
    }
    function end(commit: boolean) {
      cancelAnimationFrame(frame);
      ghost.remove();
      grid.current?.classList.remove("rate-dragging");
      items.forEach((item) => {
        item.style.removeProperty("translate");
        item.classList.remove("rate-before", "rate-after", "rate-moving");
      });
      handle.onpointerup =
        handle.onpointermove =
        handle.onpointercancel =
        handle.onlostpointercapture =
          null;
      window.removeEventListener("keydown", escape);
      cancelDrag.current = () => {};
      setDragging(false);
      if (commit) move(i, dest);
    }
    function escape(k: KeyboardEvent) {
      if (k.key === "Escape") end(false);
    }
    window.addEventListener("keydown", escape);
    cancelDrag.current = () => end(false);
    handle.onpointermove = (ev) => {
      x = ev.clientX;
      y = ev.clientY;
    };
    handle.onpointercancel = handle.onlostpointercapture = () => end(false);
    handle.onpointerup = (ev) => {
      x = ev.clientX;
      y = ev.clientY;
      cancelAnimationFrame(frame);
      paint();
      end(true);
    };
    paint();
  }
  async function publish() {
    if (
      await ask({
        title: "Опубликовать витрину?",
        message:
          "Все изменения вступят в силу вместе. Оплаченные периоды сохранятся.",
        detail: changes(doc, saved.published, carriers),
        accept: "Опубликовать",
      })
    )
      await write("publish");
  }
  return (
    <div className="tariffs stack">
      <Panel className="rate-trial">
        <div className="rate-row">
          <h3>
            <Gift size={20} aria-hidden /> Пробный период
          </h3>
          <Button
            variant="soft"
            disabled={frozen}
            onClick={() => showTrial(true)}
          >
            Настроить
          </Button>
        </div>
        {doc.trial.days ? (
          <p>
            {doc.trial.days} дн. · {trialPlan?.name || "Выберите другой тариф"}{" "}
            · слотов {doc.trial.slots}
          </p>
        ) : (
          <small>Отключён для новых компаний</small>
        )}
      </Panel>
      <div className="rate-row">
        <h2>{preview ? "Предпросмотр" : "Тарифы"}</h2>
        <div className="rate-actions">
          <Button variant="plain" onClick={() => view(!preview)}>
            <Eye size={18} />
            {preview ? "К редактированию" : "Предпросмотр"}
          </Button>
          {!preview && (
            <Button disabled={frozen} onClick={() => edit(fresh())}>
              <Plus size={18} />
              Создать тариф
            </Button>
          )}
        </div>
      </div>
      {preview ? (
        <Compare {...doc} />
      ) : (
        <>
          <div className="rate-grid" ref={grid}>
            {list.map((p, i) => {
              const hot = p.id === doc.featured;
              return (
                <RateCard
                  key={p.id}
                  p={p}
                  hot={hot}
                  tools={
                    <div className="rate-row rate-tools">
                      <Button
                        className="rate-grip"
                        variant="plain"
                        aria-label={"Переместить " + p.name}
                        disabled={frozen || list.length === 1}
                        onPointerDown={(e) => start(e, i)}
                        onKeyDown={(e) => {
                          if (
                            [
                              "ArrowRight",
                              "ArrowDown",
                              "ArrowLeft",
                              "ArrowUp",
                            ].includes(e.key)
                          ) {
                            e.preventDefault();
                            move(
                              i,
                              i +
                                (["ArrowRight", "ArrowDown"].includes(e.key)
                                  ? 1
                                  : -1),
                            );
                          }
                        }}
                      >
                        <GripVertical />
                      </Button>
                      <div className="rate-actions">
                        <Button
                          variant="plain"
                          disabled={frozen || !i}
                          aria-label={"Переместить раньше · " + p.name}
                          onClick={() => move(i, i - 1)}
                        >
                          <ArrowLeft />
                        </Button>
                        <Button
                          variant="plain"
                          disabled={frozen || i === list.length - 1}
                          aria-label={"Переместить дальше · " + p.name}
                          onClick={() => move(i, i + 1)}
                        >
                          <ArrowRight />
                        </Button>
                      </div>
                    </div>
                  }
                >
                  <div className="rate-row rate-tools">
                    <Button
                      variant="plain"
                      disabled={frozen}
                      aria-pressed={hot}
                      aria-label={
                        (hot ? "Снять выделение · " : "Выделить · ") + p.name
                      }
                      onClick={() => save({ featured: hot ? "" : p.id })}
                    >
                      <Star fill={hot ? "currentColor" : "none"} />
                    </Button>
                    <Button
                      variant="plain"
                      disabled={frozen}
                      aria-label={"Копировать · " + p.name}
                      onClick={() =>
                        edit({
                          ...p,
                          id: requestId(),
                          version: 0,
                          name: (p.name + " · копия").slice(0, 80),
                          mode: "renew",
                          start: "",
                        })
                      }
                    >
                      <Copy />
                    </Button>
                    <Button
                      variant="plain"
                      aria-label={"В архив · " + p.name}
                      disabled={frozen || list.length === 1}
                      onClick={() => choose(p)}
                    >
                      <Archive />
                    </Button>
                  </div>
                  <Button
                    variant="soft"
                    disabled={frozen}
                    onClick={() => edit(p)}
                  >
                    Изменить тариф
                  </Button>
                </RateCard>
              );
            })}
          </div>
          {hidden.length > 0 && (
            <details className="panel">
              <summary>Архив · {hidden.length}</summary>
              {hidden.map((p) => (
                <div key={p.id} className="rate-row">
                  <span>
                    {p.name} ·{" "}
                    {p.archive === "renew"
                      ? "продление доступно"
                      : "продление закрыто"}
                  </span>
                  <Button
                    variant="plain"
                    disabled={frozen}
                    onClick={() => put({ ...p, archive: "" })}
                  >
                    Восстановить
                  </Button>
                </div>
              ))}
            </details>
          )}
        </>
      )}
      <div className="rate-row">
        <small role="status">
          {busy
            ? "Сохраняем…"
            : status ||
              (saved.draft
                ? "Есть неопубликованные изменения"
                : "Опубликованная витрина")}
        </small>
        {saved.draft && (
          <div className="rate-actions">
            <Button
              variant="plain"
              disabled={frozen}
              onClick={async () => {
                if (
                  await ask({
                    title: "Отменить все правки?",
                    message:
                      "Вернётся опубликованная версия. Черновик будет удалён.",
                    accept: "Отменить правки",
                    danger: true,
                  })
                )
                  await write("discard");
              }}
            >
              Отменить
            </Button>
            <Button disabled={frozen} onClick={publish}>
              Опубликовать
            </Button>
          </div>
        )}
      </div>
      <Feedback error={error} />
      {conflict && !busy ? (
        <Panel>
          <b>Витрина изменилась в другой вкладке</b>
          <p>
            Свежая версия ·{" "}
            {(cat.draft || cat.published).plans.map((x) => x.name).join(", ")}
          </p>
          <Button
            variant="soft"
            onClick={() => {
              setSaved(cat);
              setLocal(null);
              fail("");
              say("");
            }}
          >
            Загрузить свежую версию
          </Button>
          <Button
            variant="plain"
            onClick={async () => {
              if (
                await ask({
                  title: "Заменить свежий черновик?",
                  message: "Будут сохранены правки из этой вкладки.",
                  detail: changes(doc, cat.draft || cat.published, carriers),
                  accept: "Заменить черновик",
                })
              )
                await write("save", doc, cat);
            }}
          >
            Сверить и сохранить мои правки
          </Button>
        </Panel>
      ) : (
        local &&
        !busy && (
          <Button onClick={() => write("save", local)}>
            Повторить сохранение
          </Button>
        )
      )}
      {editing && (
        <TariffEditor
          initial={editing}
          close={() => edit(undefined)}
          save={put}
        />
      )}
      {trial && (
        <TrialEditor
          doc={doc}
          close={() => showTrial(false)}
          save={(t) => {
            showTrial(false);
            void save({ trial: t });
          }}
        />
      )}
      {archive && (
        <Sheet
          title={"В архив · " + archive.name}
          close={() => choose(undefined)}
        >
          <p>
            После публикации тариф исчезнет из витрины. Выберите условия для
            действующих компаний.
          </p>
          <Button onClick={() => put({ ...archive, archive: "renew" })}>
            Разрешить продление
          </Button>
          <Button
            variant="soft"
            onClick={() => put({ ...archive, archive: "stop" })}
          >
            Закрыть продление
          </Button>
        </Sheet>
      )}
    </div>
  );
}
