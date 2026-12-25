import { test, expect } from "@playwright/test";
import { account, admin } from "../local";

test("persists pauses across reloads and edits work intervals from the weekly view", async ({ page }) => {
  const u = await account();
  try {
    const date = new Date().toISOString().slice(0, 10);
    await u.db.from("profiles").update({ time_zone: "UTC" }).eq("id", u.id);
    const task = (await u.db.from("tasks").insert({ user_id: u.id, title: "Recorded" }).select().single())
      .data!;
    const session = (
      await u.db
        .from("focus_sessions")
        .insert({
          user_id: u.id,
          task_id: task.id,
          started_at: date + "T08:00:00Z",
          ended_at: date + "T10:00:00Z",
          duration_seconds: 7200,
        })
        .select()
        .single()
    ).data!;
    await page.goto("/login");
    await page.locator("input[name=email]").fill(u.email);
    await page.locator("input[name=password]").fill(u.password);
    await page.locator("button[type=submit]").first().click();
    await page.waitForURL("**/hoy");
    await page.goto("/enfoque/semana");
    const main = page.getByRole("main"),
      dialog = page.getByRole("dialog");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await main.getByTitle("Recorded · 2:00:00").click();
    await dialog.getByLabel("Nota", { exact: true }).fill("Corregida");
    await button("Añadir tramo").click();
    await dialog.locator("select").last().selectOption("pause");
    await button("Guardar").click();
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await u.db.from("focus_sessions").select("duration_seconds,note").eq("id", session.id).single())
            .data,
      )
      .toMatchObject({ duration_seconds: 3600, note: "Corregida" });
    await main.getByRole("button", { name: "Enfocarme", exact: true }).click();
    await dialog.getByLabel("Modo de enfoque").selectOption("25/5");
    await button("Iniciar").click();
    const pill = page.locator('button[title="Sin tarea"]');
    await pill.click();
    await button("Pausar").click();
    await expect(button("Reanudar")).toBeVisible();
    const remaining = await page.getByRole("timer").innerText();
    await page.reload();
    await pill.click();
    await expect(page.getByRole("timer")).toHaveText(remaining);
    await button("Reanudar").click();
    await button("Terminar tramo").click();
    await expect(button("Continuar trabajando")).toBeVisible();
    await button("Continuar trabajando").click();
    await expect(button("Pausar")).toBeVisible();
    await button("Detener").click();
    await expect(page.getByRole("timer")).toHaveCount(0);
    await expect(pill).toHaveCount(0);
    await expect
      .poll(async () => (await u.db.from("focus_sessions").select().is("ended_at", null)).data?.length)
      .toBe(0);
  } finally {
    await admin.auth.admin.deleteUser(u.id);
  }
});
