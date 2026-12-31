import { expect, test } from "@playwright/test";

test("health endpoint reports UniChat", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  expect(body.ok).toBe(true);
  expect(body.name).toBe("unichat");
});

test("legacy web shell loads Ask/Plan composer", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".brand-name")).toHaveText("UNICHAT");
  await expect(page.locator("#prompt")).toBeVisible();
  await expect(page.locator("#chat-recipe")).toBeVisible();
  await expect(page.locator("#btn-run")).toBeVisible();
  await page.locator("#chat-recipe").selectOption("builtin.plan_change");
  await expect(page.locator("#chat-recipe")).toHaveValue("builtin.plan_change");
});
