import { test, expect } from "@playwright/test";
import { account, admin } from "../local";

test("keeps the active clock across routes, shows overdue tasks and restores modal focus", async ({
  page,
}) => {
  const user = await account();
  try {
    const { data, error } = await user.db
      .from("tasks")
      .insert(
        Array.from({ length: 10 }, (_, i) => ({
          user_id: user.id,
          title: "Late " + i,
          due_date: "2020-01-01",
        })),
      )
      .select("id");
    expect(error).toBeNull();
    expect(
      (await user.db.from("focus_sessions").insert({ user_id: user.id, task_id: data![0].id })).error,
    ).toBeNull();
    let polls = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/api/focus/active")) polls++;
    });
    await page.goto("/login");
    await page.locator("input[name=email]").fill(user.email);
    await page.locator("input[name=password]").fill(user.password);
    await page.locator("button[type=submit]").first().click();
    await page.waitForURL("**/hoy");
    const review = page.getByRole("button", { name: "Revisar vencidas" });
    await expect(review).toBeVisible();
    await expect(page.getByText("Atrasadas (10)", { exact: true })).toBeVisible();
    await review.click();
    const dialog = page.getByRole("dialog", { name: "Tareas de hoy" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(review).toBeFocused();
    const pill = page.locator('button[title="Late 0"]');
    await expect(pill).toBeVisible();
    const initial = polls;
    await page.getByRole("tab", { name: "Todas", exact: true }).click();
    await page.waitForURL("**/tareas");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(pill).toBeVisible();
    expect(polls).toBe(initial);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(pill).toHaveCount(0);
    await page.getByRole("button", { name: "Salir", exact: true }).click();
    await page.waitForURL("**/login");
    await page.goto("/ajustes");
    await expect(page).toHaveURL(/login/);
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});
