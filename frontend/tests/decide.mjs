import assert from "node:assert/strict";

export async function acceptDecision(page, label) {
  const action = page.locator("dialog[open] .decision-accept");
  if (label) assert.equal(await action.innerText(), label);
  await action.click();
  await action.waitFor({ state: "detached" });
}
