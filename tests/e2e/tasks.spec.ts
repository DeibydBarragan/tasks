import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { account, admin } from "../local";
test("auth, search, pagination, reminders, save, cancel and export", async ({ page }) => {
  const user = await account();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const anon = await page.request.get("/api/export");
    expect(anon.status()).toBe(401);
    const { error } = await user.db.from("tasks").insert(
      Array.from({ length: 505 }, (_, i) => ({
        user_id: user.id,
        title: "Sample " + i,
        position: 505 - i,
        created_at: new Date(1600000000000 + i * 1000).toISOString(),
      })),
    );
    expect(error).toBeNull();
    await page.goto("/login");
    await page.locator("input[name=email]").fill(user.email);
    await page.locator("input[name=password]").fill(user.password);
    await page.locator("button[type=submit]").first().click();
    await page.waitForURL("**/hoy");
    await page.goto("/tareas");
    await page.getByRole("button", { name: /Ver más/ }).click();
    await expect(page.getByText("Sample 430", { exact: true })).toBeVisible();
    for (const name of ["Tablero", "Flujos", "Lista"]) {
      await page.getByRole("group", { name: "Vista" }).getByRole("button", { name, exact: true }).click();
      await expect(page.getByRole("button", { name: /Ver más.*425/ })).toBeVisible();
      await expect(page.getByText("Sample 430", { exact: true }).first()).toBeVisible();
      await expect(page.getByText("Sample 0", { exact: true })).toHaveCount(0);
    }
    await page.getByPlaceholder(/Buscar por título/).fill("Sample 0");
    await expect(page.getByText("Sample 0", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Nueva tarea", exact: true }).click();
    const form = page.locator("#task-form");
    await form.locator("input[name=title]").fill("Sample 0 draft");
    await form.locator("[name=scheduled_date]").fill("2035-04-03");
    await form.locator("[name=due_date]").fill("2035-04-02");
    await expect(form.getByText("El plan es posterior al vencimiento.")).toBeVisible();
    await form.locator("[name=scheduled_date]").fill("2035-04-01");
    await expect(form.getByText("El plan es posterior al vencimiento.")).toHaveCount(0);
    await form.getByText("Ninguna (tarea inicial o independiente)", { exact: true }).click();
    const selector = page.getByPlaceholder("Buscar tarea anterior…");
    await expect(page.getByRole("listbox").getByText("Ver más")).toBeVisible();
    await selector.fill("Sample 497");
    await expect(page.getByRole("option", { name: "Sample 497" })).toBeVisible();
    await selector.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Sample 497" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(form).toBeVisible();
    await page.getByText("Añadir recordatorio", { exact: true }).click();
    const submit = page.locator("button[form=task-form]");
    await page.context().setOffline(true);
    try {
      await submit.click();
      await expect(form.getByText(/Sin conexión/)).toBeVisible();
      await expect(form.locator("input[name=title]")).toHaveValue("Sample 0 draft");
      await expect(form.locator("input[type=datetime-local]")).toHaveCount(1);
    } finally {
      await page.context().setOffline(false);
    }
    await submit.click();
    await expect(form).toHaveCount(0);
    const edit = page.locator('[title="Editar Sample 0 draft"]');
    await edit.click();
    await expect(form.locator("[name=scheduled_date]")).toHaveValue("2035-04-01");
    await expect(form.locator("[name=due_date]")).toHaveValue("2035-04-02");
    const date = form.locator("input[type=datetime-local]");
    await expect(date).toHaveCount(1);
    await date.locator("..").locator("button").click();
    await expect(date).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await edit.click();
    await expect(date).toHaveCount(1);
    await date.locator("..").locator("button").click();
    await submit.click();
    await expect(form).toHaveCount(0);
    await page.getByRole("button", { name: "Nueva tarea", exact: true }).click();
    await expect(form.locator("input[name=title]")).toHaveValue("");
    await expect(date).toHaveCount(0);
    await page.keyboard.press("Escape");
    const res = await page.request.get("/api/export");
    expect(res.ok()).toBe(true);
    const snapshot = await res.json();
    expect(snapshot.counts.tasks).toBe(506);
    expect(snapshot.reminders).toEqual([]);
    for (const route of [
      "/proximos",
      "/calendario",
      "/eisenhower",
      "/enfoque/semana",
      "/enfoque/informes",
      "/enfoque/calendario",
      "/ajustes",
    ]) {
      const result = await page.goto(route);
      expect(result?.status()).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
    }
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exportar datos" }).click();
    const file = await download;
    const json = JSON.parse(await readFile(await file.path(), "utf8"));
    expect(json.tasks).toHaveLength(506);
    expect(json.language).toBe("es");
    expect(["light", "dark"]).toContain(json.theme);
    expect(json.version).toBe(2);
    const picker = page.locator("input[type=file]");
    for (const message of ["Restauración completada.", "Esta copia ya se importó."]) {
      await picker.setInputFiles([]);
      await picker.setInputFiles({
        name: "backup.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(json)),
      });
      await page.getByRole("button", { name: "Confirmar importación" }).click();
      await expect(page.getByText(message, { exact: true })).toBeVisible({ timeout: 15000 });
    }
    expect((await (await page.request.get("/api/export")).json()).tasks).toHaveLength(1012);
    expect(errors).toEqual([]);
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});
