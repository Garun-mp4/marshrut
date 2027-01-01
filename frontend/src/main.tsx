import { ShieldAlert, MapPinOff } from "lucide-react";
import { Empty } from "./Entry";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Navigate,
  Routes,
  Route,
  useLocation,
  Link,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Gate, Session, Header, useData, Wait } from "./ui";
import { DriverRegistration } from "./DriverRegistration";
import { ModeMemory } from "./Modes";
import { Workspace } from "./Workspace";
import { Driver } from "./Driver";
import { Admin } from "./Admin";
import { Company } from "./Company";
import { Search, Trip, Orders } from "./Passenger";
import { Account } from "./Account";
import { DecisionProvider } from "./Decision";
import "./base.css";
import { bindInteractions } from "./design/interaction";
import "./service.css";
import { Waitlist } from "./Waitlist";
import { Finance } from "./Finance";
import { DriverShifts } from "./Shifts";
import { Notices } from "./Notices";
import { AccessLink, RegistrationSuccess, Security } from "./Access";
import Landing from "./Landing";
const client = new QueryClient();
function App() {
  const { pathname, state } = useLocation();
  const q = useData("me", 30000);
  const registration = pathname === "/app/registered" && state?.registered;
  const [checked, setChecked] = useState<number>();
  const [driverPhoto, setDriverPhoto] = useState<string>();
  useEffect(() => {
    // Refresh only after leaving checkout. Resetting /me while still on the
    // trip can remount its empty seat picker and trigger a back navigation.
    if (!registration) {
      setChecked(undefined);
      return;
    }
    let active = true;
    void client.invalidateQueries({ queryKey: ["me"] }).then(() => {
      if (active) setChecked(registration);
    });
    return () => {
      active = false;
    };
  }, [registration]);
  // A successful /me can report expiry without a storage event in this tab.
  // Clear the old user's forms too, including public routes with a checkout.
  // A guest signing in mid-booking must keep the seats they just selected.
  const account = useRef(localStorage.mrAccount);
  const [generation, reset] = useState(0);
  useLayoutEffect(() => {
    if (!q.data) return;
    const next = String(q.data.id || "");
    if (account.current && account.current !== next) {
      sessionStorage.clear();
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      reset((v) => v + 1);
    }
    account.current = next;
  }, [q.data]);
  const context = pathname.startsWith("/app/trip/") ? location.search : "";
  useEffect(() => {
    function changed(e: StorageEvent) {
      if (e.key !== "mrAccount") return;
      void client.cancelQueries({ queryKey: ["me"] });
      // A guest may confirm a letter in another tab. Keep public seat data
      // mounted while /me refreshes, otherwise the original selection is lost.
      if (e.oldValue || account.current) {
        sessionStorage.clear();
        client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      }
      client.setQueryData(["me"], {});
      client.invalidateQueries({ queryKey: ["me"] });
    }
    function restored(e: PageTransitionEvent) {
      if (e.persisted && navigator.onLine) location.reload();
    }
    window.addEventListener("pageshow", restored);
    window.addEventListener("storage", changed);
    return () => {
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("storage", changed);
    };
  }, []);
  const offline =
    pathname === "/app/shifts" ||
    pathname.startsWith("/app/driver/") ||
    pathname.startsWith("/app/orders");
  // Keep an already displayed offline screen mounted while /me reconnects.
  // Replacing its component would dismiss the user's open confirmation.
  const cachedPage = useRef("");
  const showCache =
    offline &&
    !q.data &&
    (!navigator.onLine || q.isError || cachedPage.current === pathname);
  useLayoutEffect(() => {
    cachedPage.current = showCache ? pathname : "";
  }, [pathname, showCache]);
  useEffect(() => {
    if (pathname !== "/") window.scrollTo(0, 0);
    if (
      import.meta.env.PROD &&
      "serviceWorker" in navigator &&
      pathname.startsWith("/app")
    )
      navigator.serviceWorker.register("/sw.js");
  }, [pathname]);
  if (pathname === "/")
    return (
      <Session.Provider value={q.data || {}}>
        <Header />
        <Landing />
      </Session.Provider>
    );
  if (!q.data && !showCache && pathname != "/app") return <Wait q={q} />;
  if (pathname === "/app/registered") {
    if (registration && (checked !== registration || q.isError))
      return <Wait q={q} />;
    if (!q.data?.id || q.data.id !== state?.registered)
      return <Navigate to="/app/profile" replace />;
    return <RegistrationSuccess context={state.resume || {}} />;
  }
  return (
    <Session.Provider value={q.data || {}}>
      {q.data?.id && <ModeMemory key={q.data.id} user={q.data} />}
      <Header driverPhoto={driverPhoto} />
      <div className="app">
        <main className="wrap">
          <div className="demo">
            Учебные рейсы · используйте только вымышленные данные
          </div>
          <Routes key={generation}>
            <Route path="/app/access" element={<AccessLink />} />
            <Route
              path="/app/security"
              element={
                <Gate>
                  <Security />
                </Gate>
              }
            />
            <Route
              path="/app/become-driver"
              element={
                <Gate>
                  <DriverRegistration />
                </Gate>
              }
            />
            <Route
              path="/app/waitlist/:id?"
              element={
                <Gate>
                  <Waitlist key={pathname + location.search} />
                </Gate>
              }
            />
            <Route
              path="/app/finance"
              element={
                <Gate>
                  <Finance key={location.search + q.data?.id} />
                </Gate>
              }
            />
            <Route
              path="/app/shifts"
              element={
                <Gate cached={showCache}>
                  <DriverShifts />
                </Gate>
              }
            />
            <Route
              path="/app/notices"
              element={
                <Gate>
                  <Notices />
                </Gate>
              }
            />
            <Route
              path="/app/driver/cab/:section"
              element={
                <Gate>
                  <Workspace onPhoto={setDriverPhoto} />
                </Gate>
              }
            />
            <Route
              path="/app/driver"
              element={
                <Gate>
                  <Workspace onPhoto={setDriverPhoto} />
                </Gate>
              }
            />
            <Route path="/app" element={<Search />} />
            <Route
              path="/app/trip/:id"
              element={<Trip key={pathname + context} />}
            />
            <Route
              path="/app/orders/:id?"
              element={
                <Gate cached={showCache}>
                  <Orders />
                </Gate>
              }
            />
            <Route
              path="/app/driver/:id"
              element={
                <Gate cached={showCache}>
                  <Driver />
                </Gate>
              }
            />
            <Route
              path="/app/company/:id"
              element={
                <Gate>
                  <Company key={pathname} />
                </Gate>
              }
            />
            <Route
              path="/app/admin"
              element={
                <Gate>
                  {q.data?.admin ? (
                    <Admin />
                  ) : (
                    <Empty icon={ShieldAlert} title="Нет доступа">
                      <p>
                        Панель доступна только администратору сервиса. Проверьте
                        аккаунт в профиле.
                      </p>
                      <Link className="btn" to="/app/profile">
                        Вернуться в профиль
                      </Link>
                    </Empty>
                  )}
                </Gate>
              }
            />
            {["profile", "invite", "business"].map((mode) => (
              <Route
                key={mode}
                path={"/app/" + mode}
                element={
                  <Gate>
                    <Account mode={mode} />
                  </Gate>
                }
              />
            ))}
            <Route
              path="*"
              element={
                <Empty icon={MapPinOff} title="Страница не найдена">
                  <p>Проверьте адрес или выберите другой раздел.</p>
                  <Link className="btn" to="/app">
                    Вернуться к поиску
                  </Link>
                </Empty>
              }
            />
          </Routes>
        </main>
      </div>
    </Session.Provider>
  );
}
const unbind = bindInteractions(document);
if (import.meta.hot) import.meta.hot.dispose(unbind);
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <DecisionProvider>
        <App />
      </DecisionProvider>
    </BrowserRouter>
  </QueryClientProvider>,
);
