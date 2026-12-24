import { expect, test, type Locator } from "@playwright/test";
import { account, admin } from "../local";

for (const touch of [false, true]) {
  test.describe(touch ? "touch" : "keyboard", () => {
    test.use(touch ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {});
    test("creates, orders, persists, completes, undoes and focuses a task", async ({ page }) => {
      const user = await account();
      const activate = async (control: Locator) => {
        await expect(control).toBeVisible();
        if (touch) await control.tap();
        else await control.press("Enter");
      };
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      try {
        const { error } = await user.db.from("tasks").insert({ user_id: user.id, title: "Alpha" });
        expect(error).toBeNull();
        await page.goto("/login");
        await page.locator("input[name=email]").fill(user.email);
        await page.locator("input[name=password]").fill(user.password);
        await activate(page.locator("button[type=submit]").first());
        await page.waitForURL("**/hoy");
        await page.goto("/tareas");
        await activate(button("Nueva tarea"));
        await page.locator("#task-form input[name=title]").fill("Beta");
        await activate(page.locator("button[form=task-form]"));
        const titles = page.getByRole("button", { name: /^Ver detalle: (Alpha|Beta)$/ });
        await expect(titles).toHaveCount(2);
        const first = await titles.first().innerText();
        const last = await titles.last().innerText();
        if (touch) await activate(button("Subir " + last));
        else await titles.last().press("Alt+ArrowUp");
        await expect(titles.first()).toHaveText(last);
        await page.reload();
        await expect(titles.first()).toHaveText(last);
        await activate(page.getByRole("checkbox", { name: "Marcar como completada" }).first());
        await expect(titles).toHaveCount(1);
        await expect(titles.first()).toHaveText(first);
        await activate(button("Deshacer"));
        await expect(titles).toHaveCount(2);
        await activate(button("Enfocarme").first());
        await activate(page.getByRole("dialog").getByRole("button", { name: "Iniciar", exact: true }));
        await expect(page.locator('button[title="' + last + '"]')).toBeVisible();
        await activate(button("Detener"));
        await expect(button("Detener")).toHaveCount(0);
      } finally {
        await admin.auth.admin.deleteUser(user.id);
      }
    });
  });
}

test("distinguishes completed tasks and checklist progress, and preserves a free session", async ({
  page,
}) => {
  const user = await account();
  try {
    const now = new Date().toISOString();
    const day = now.slice(0, 10);
    const base = { user_id: user.id, due_date: day, checklist: [], status: "pending" };
    await user.db.from("profiles").update({ time_zone: "UTC" }).eq("id", user.id);
    const { error } = await user.db.from("tasks").insert([
      { ...base, title: "Finished", status: "completed", completed_at: now },
      {
        ...base,
        title: "Partial",
        checklist: Array.from({ length: 4 }, (_, i) => ({
          id: crypto.randomUUID(),
          text: String(i),
          done: i < 3,
        })),
      },
      { ...base, title: "Empty" },
    ]);
    expect(error).toBeNull();
    expect((await user.db.from("focus_sessions").insert({ user_id: user.id })).error).toBeNull();
    await page.goto("/login");
    await page.locator("input[name=email]").fill(user.email);
    await page.locator("input[name=password]").fill(user.password);
    await page.locator("button[type=submit]").first().click();
    await page.waitForURL("**/hoy");
    await expect(page.getByText("1 de 3 tareas completas")).toBeVisible();
    await expect(page.getByText(/Avance medio.*58,3/)).toBeVisible();
    await page.getByRole("button", { name: /Enfoque libre/ }).click();
    await expect(page.getByRole("heading", { name: "Enfoque libre" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Completar tarea" })).toHaveCount(0);
  } finally {
    await admin.auth.admin.deleteUser(user.id);
  }
});
