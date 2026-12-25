import { test, expect } from "@playwright/test";
import { account, admin } from "../local";
import { addDaysISO } from "@/lib/dates";

test("plans from estimates, handles overlaps, and shows the same daily capacity in all views", async ({
  page,
}, info) => {
  const user = await account();
  try {
    const today = new Date().toISOString().slice(0, 10);
    const day = addDaysISO(today, 1);
    await user.db
      .from("profiles")
      .update({ time_zone: "UTC", availability: Array(7).fill(480) })
      .eq("id", user.id);
    const { error } = await user.db.from("tasks").insert(
      [4, 7, 10].map((h, i) => ({
        user_id: user.id,
        title: "Plan " + h,
        estimated_hours: h,
        scheduled_date: addDaysISO(day, i),
      })),
    );
    expect(error).toBeNull();
    await page.goto("/login");
    await page.locator("[name=email]").fill(user.email);
    await page.locator("[name=password]").fill(user.password);
    await page.locator("button[type=submit]").first().click();
    await page.waitForURL("**/hoy");
    for (const route of ["/proximos", "/calendario"]) {
      await page.goto(route);
      for (const label of ["Disponible · 4 h / 8 h", "Carga alta · 7 h / 8 h", "Sobrecarga · 10 h / 8 h"]) {
        if (route === "/calendario" && addDaysISO(day, 2).slice(0, 7) !== today.slice(0, 7)) break;
        await expect(page.getByRole("main").getByText(label, { exact: true })).toBeVisible();
      }
    }
    await page.goto("/agenda?day=" + day);
    const main = page.getByRole("main");
    const dialog = page.getByRole("dialog");
    const add = main.getByRole("button", { name: "Nuevo bloque" });
    await add.click();
    await dialog.getByText("Sin tarea", { exact: true }).click();
    await page.getByRole("option", { name: /Plan 4/ }).click();
    await expect(dialog.locator("[name=minutes]")).toHaveValue("240");
    await dialog.locator("[name=date]").fill(day);
    await dialog.locator("[name=minutes]").fill("90");
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(main.getByText("Sin distribuir · 2,5 h", { exact: true })).toBeVisible();
    await add.click();
    await dialog.getByRole("button", { name: "Descanso" }).click();
    await dialog.locator("[name=date]").fill(day);
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expect(dialog.getByRole("alert")).toContainText("otro bloque");
    await dialog.locator("[name=time]").fill("10:30");
    await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.reload();
    await expect(main.getByTitle("Plan 4 · 09:00 – 10:30")).toBeVisible();
    await expect(main.getByTitle("Descanso · 10:30 – 11:30")).toBeVisible();
    await page.screenshot({ path: info.outputPath("agenda.png") });
    const block = main.getByTitle("Plan 4 · 09:00 – 10:30");
    await block.dragTo(block, { sourcePosition: { x: 25, y: 15 }, targetPosition: { x: 25, y: 35 } });
    await expect(dialog.locator("[name=time]")).toHaveValue("09:30");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await block.getByTitle("Cambiar duración").dragTo(block, { targetPosition: { x: 25, y: 65 } });
    await expect(dialog.locator("[name=minutes]")).toHaveValue("60");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await main.getByRole("button", { name: "Disponibilidad", exact: true }).click();
    await dialog.locator("input[type=date]").fill(day);
    await dialog.locator("[name=hours]").fill("0");
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expect(main.getByText("Fuera de horario · 1,5 h / 0 h")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(add).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});
