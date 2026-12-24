import { test, expect } from "@playwright/test";
import { account, admin } from "../local";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test("mobile matrix paginates, filters, completes and undoes one task", async ({ page }) => {
  const user = await account();
  try {
    const { error } = await user.db
      .from("tasks")
      .insert(
        Array.from({ length: 24 }, (_, i) => ({ user_id: user.id, title: "Mobile " + i, position: i })),
      );
    expect(error).toBeNull();
    await page.goto("/login");
    await page.locator("input[name=email]").fill(user.email);
    await page.locator("input[name=password]").fill(user.password);
    await page.locator("button[type=submit]").first().tap();
    await page.waitForURL("**/hoy");
    await page.goto("/eisenhower");
    const target = page.getByText("Mobile 23", { exact: true });
    await expect(target).toHaveCount(0);
    await page.getByRole("button", { name: /Ver más.*4/ }).tap();
    await expect(target).toBeVisible();
    await page.getByPlaceholder(/Buscar por título/).fill("Mobile 23");
    const check = page.getByRole("checkbox", { name: "Marcar como completada" });
    await expect(check).toHaveCount(1);
    await check.tap();
    await expect(target).toHaveCount(0);
    await page.getByRole("button", { name: "Deshacer", exact: true }).tap();
    await expect(target).toBeVisible();
    await expect(check).toHaveAttribute("aria-checked", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});
