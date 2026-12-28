// Keep a real non-secure HTTP origin in Chromium. Resolve only this test
// host to the local Preview instance, even on machines with an OS proxy.
// Forward original cookies, Host, Origin and CSRF headers to the real stack.
import assert from "node:assert/strict";
export async function localHttp(page, base) {
  assert(
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) &&
      !base.endsWith(":5173"),
  );
  const host = "marshrut.test:" + new URL(base).port;
  await page.route("http://" + host + "/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    const response = await route.fetch({
      url: base + url.pathname + url.search,
      headers: { ...(await req.allHeaders()), host },
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  });
}
