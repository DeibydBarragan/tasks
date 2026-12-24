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
    await expect(page.locator('button[title="Late 0"]')).toBeVisible();
    await review.click({ timeout: 5000 });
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
    await page.getByRole("link", { name: "Todas", exact: true }).click();
    await expect(page).toHaveURL(/\/tareas$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(pill).toBeVisible();
    expect(polls).toBe(initial);
    await page.getByRole("button", { name: "Cambiar idioma" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
    await expect(pill).toBeVisible();
    await page.getByRole("button", { name: "Switch language" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await pill.click();
    await expect(page.getByRole("timer")).toBeVisible();
    await expect(page.getByRole("button", { name: "Completar tarea", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Minimizar enfoque" }).click();
    await expect(pill).toBeVisible();
    await page.getByRole("button", { name: "Detener", exact: true }).click();
    await expect(pill).toHaveCount(0);
    await page.locator('[title="Editar Late 0"]').click();
    const title = page.locator("#task-form input[name=title]");
    await title.fill("My draft");
    const remote = await user.db
      .from("tasks")
      .update({ title: "Other edit", updated_at: new Date().toISOString() })
      .eq("id", data![0].id);
    expect(remote.error).toBeNull();
    await page.locator("button[form=task-form]").click();
    await expect(page.getByText(/Versión guardada.*Other edit/)).toBeVisible();
    await expect(title).toHaveValue("My draft");
    await page.getByRole("button", { name: "Reaplicar borrador" }).click();
    await page.locator("button[form=task-form]").click();
    await expect(page.getByText("My draft", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Salir", exact: true }).click();
    await page.waitForURL("**/login");
    await page.goto("/ajustes");
    await expect(page).toHaveURL(/login/);
    const other = await account();
    try {
      await page.locator("input[name=email]").fill(other.email);
      await page.locator("input[name=password]").fill(other.password);
      await page.locator("button[type=submit]").first().click();
      await page.waitForURL("**/hoy");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(review).toHaveCount(0);
      await page.goto("/tareas");
      await expect(page.getByText("My draft", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Detener", exact: true })).toHaveCount(0);
    } finally {
      await admin.auth.admin.deleteUser(other.id);
    }
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});
