import { expect, test, type Page } from "@playwright/test";
import { account, admin } from "../local";
import { addDaysISO, monthRange } from "@/lib/dates";

async function login(page: Page, user: Awaited<ReturnType<typeof account>>) {
  await page.goto("/login");
  await page.locator("input[name=email]").fill(user.email);
  await page.locator("input[name=password]").fill(user.password);
  await page.locator("button[type=submit]").first().click();
  await page.waitForURL("**/hoy");
}

test("upcoming list, board and flows agree on civil days, lists, matches and hidden steps", async ({
  page,
}) => {
  const user = await account();
  try {
    const today = new Date().toISOString().slice(0, 10);
    const list = (await user.db.from("task_lists").select().single()).data!;
    const { error } = await user.db.from("profiles").update({ time_zone: "UTC" }).eq("id", user.id);
    expect(error).toBeNull();
    const insert = async (
      title: string,
      days: number,
      next: string | null,
      completed = false,
      assigned = false,
    ) => {
      const res = await user.db
        .from("tasks")
        .insert({
          user_id: user.id,
          title,
          due_date: addDaysISO(today, days),
          next_task_id: next,
          list_id: assigned ? list.id : null,
          status: completed ? "completed" : "pending",
          completed_at: completed ? new Date().toISOString() : null,
        })
        .select("id")
        .single();
      expect(res.error).toBeNull();
      return res.data!.id;
    };
    const end = await insert("Context C", 8, null);
    const middle = await insert("Middle B", 7, end);
    await insert("Hidden A", 1, middle, true);
    await insert("Assigned", 1, null, false, true);
    await login(page, user);
    await page.goto("/proximos");
    const details = page.getByRole("button", { name: /^Ver detalle: / });
    const mode = (name: string) =>
      page.getByRole("group", { name: "Vista" }).getByRole("button", { name, exact: true }).click();
    await expect(details).toHaveCount(2);
    await page.getByRole("switch", { name: "Mostrar completadas" }).click();
    await expect(details).toHaveCount(3);
    await page.getByRole("button", { name: /Sin lista.*1/ }).click();
    await expect(details).toHaveCount(2);
    await mode("Tablero");
    await expect(details).toHaveCount(2);
    await page.getByRole("switch", { name: "Ocultar completadas" }).click();
    await expect(details).toHaveCount(1);
    await expect(details).toHaveText("Middle B");
    await mode("Lista");
    await expect(details).toHaveText("Middle B");
    await page.getByPlaceholder(/Buscar por título/).fill("Middle B");
    await mode("Flujos");
    await expect(page.getByText("0/1", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Ver detalle: Context C" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Ver detalle: Hidden A" })).toHaveCount(0);
    await expect(page.getByRole("img", { name: "Completadas" }).first()).toBeVisible();
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});

test("same focus total across views, profile refresh and complete calendar weeks", async ({ page }) => {
  const user = await account();
  try {
    const today = new Date().toISOString().slice(0, 10);
    await user.db.from("profiles").update({ time_zone: "UTC" }).eq("id", user.id);
    const task = await user.db
      .from("tasks")
      .insert({ user_id: user.id, title: "Informe semanal", estimated_hours: 2 })
      .select("id")
      .single();
    expect(task.error).toBeNull();
    const earlier = await user.db.from("focus_sessions").insert({
      user_id: user.id,
      task_id: task.data!.id,
      started_at: "2020-01-01T01:00:00Z",
      ended_at: "2020-01-01T01:30:00Z",
      duration_seconds: 1800,
    });
    expect(earlier.error).toBeNull();
    const { error } = await user.db.from("focus_sessions").insert({
      task_id: task.data!.id,
      user_id: user.id,
      started_at: today + "T01:00:00Z",
      ended_at: today + "T03:00:00Z",
      duration_seconds: 7200,
    });
    expect(error).toBeNull();
    await login(page, user);
    for (const route of ["semana", "informes", "calendario", "semana"]) {
      await page.goto("/enfoque/" + route);
      await expect(page.getByText(/Total: 2 h/).first()).toBeVisible();
      if (route === "semana") {
        await page.getByRole("main").getByText("Estimación y tiempo real", { exact: true }).click();
        const row = page.getByRole("row", { name: /Informe semanal/ });
        await expect(row).toContainText("2:30:00");
        await expect(row).toContainText("+30:00 (+25 %)");
      }
    }
    await page.goto("/calendario");
    const days = page.getByRole("button", { name: /pendientes, .*completadas/ });
    const month = Number(today.slice(5, 7)) - 1;
    for (const offset of [0, 1]) {
      const { from, to } = monthRange(Number(today.slice(0, 4)), month + offset);
      await expect(days).toHaveCount(1 + (Date.parse(to) - Date.parse(from)) / 86400000);
      if (!offset) await page.getByRole("button", { name: "Mes siguiente" }).click();
    }
    await page.goto("/ajustes");
    await page.getByRole("button", { name: "Editar nombre" }).click();
    await page.locator("input[name=name]").fill("Nuevo Usuario");
    await page.getByRole("dialog").getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByText("Nuevo Usuario", { exact: true })).toBeVisible();
    await expect(page.getByText("Nuevo", { exact: true })).toBeVisible();
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});
