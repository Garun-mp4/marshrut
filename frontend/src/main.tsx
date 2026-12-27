import { lazy, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Gate, Session, Header, useData, Wait } from "./ui";
import { Workspace } from "./Workspace";
import { Driver } from "./Driver";
import { Company } from "./Company";
import { Search, Trip, Orders } from "./Passenger";
import { Account } from "./Account";
import "./base.css";
const Landing = lazy(() => import("./Landing"));
const client = new QueryClient();
function App() {
  const { pathname } = useLocation();
  const q = useData(pathname === "/" ? "" : "me");
  const offline =
    pathname.startsWith("/app/driver/") || pathname.startsWith("/app/orders");
  useEffect(() => {
    window.scrollTo(0, 0);
    if (
      import.meta.env.PROD &&
      "serviceWorker" in navigator &&
      pathname.startsWith("/app")
    )
      navigator.serviceWorker.register("/sw.js");
  }, [pathname]);
  if (pathname === "/")
    return (
      <Suspense fallback={<a href="/app">Найти рейс</a>}>
        <Landing />
      </Suspense>
    );
  if (
    !q.data &&
    (!offline || (navigator.onLine && !q.isError)) &&
    pathname != "/app"
  )
    return <Wait q={q} />;
  return (
    <Session.Provider value={q.data || {}}>
      <Header />
      <div className="app">
        <main className="wrap">
          <div className="demo">
            Учебные рейсы · используйте только вымышленные данные
          </div>
          <Routes>
            <Route
              path="/app/driver/cab/:section"
              element={
                <Gate>
                  <Workspace />
                </Gate>
              }
            />
            <Route
              path="/app/driver"
              element={
                <Gate>
                  <Workspace />
                </Gate>
              }
            />
            <Route path="/app" element={<Search />} />
            <Route path="/app/trip/:id" element={<Trip />} />
            <Route
              path="/app/orders/:id?"
              element={
                !q.data ? (
                  <Orders />
                ) : (
                  <Gate>
                    <Orders />
                  </Gate>
                )
              }
            />
            <Route
              path="/app/driver/:id"
              element={
                !q.data ? (
                  <Driver />
                ) : (
                  <Gate>
                    <Driver />
                  </Gate>
                )
              }
            />
            <Route
              path="/app/company/:id"
              element={
                <Gate>
                  <Company />
                </Gate>
              }
            />
            <Route
              path="/app/admin"
              element={
                <Gate>
                  <Company platform />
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
            <Route path="*" element={<a href="/app">Вернуться к поиску</a>} />
          </Routes>
        </main>
      </div>
    </Session.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
);
