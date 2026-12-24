import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

// Isolate the initial React render of the two matrix implementations.
// The probe replaces each card body with a counter, not the selection or quadrant logic.
const baseline = "809bd40";
const previous = (file) => execFileSync("git", ["show", baseline + ":" + file], { encoding: "utf8" });
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import {createRoot} from "react-dom/client";
      import {flushSync} from "react-dom";
      import {EisenhowerMatrix as Before} from "previous-matrix";
      import {EisenhowerMatrix as After} from "./features/tasks/eisenhower-matrix";
      window.measure = (tasks, initial) => {
        function mount(element) {
          const node = document.createElement("div");
          document.body.appendChild(node);
          const root = createRoot(node);
          window.cards = 0;
          flushSync(() => root.render(element));
          const count = window.cards;
          root.unmount();
          node.remove();
          return count;
        }
        return { before: mount(<Before lists={[]} tasks={tasks}/>), after: mount(<After lists={[]} initial={initial}/>) };
      };
    `,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "matrix-render",
      setup(b) {
        b.onResolve(
          {
            filter:
              /^(previous-matrix|\.\/move-controls|@\/lib\/task-filters|@\/components\/|@\/features\/(tasks\/(task-toolbar|task-form-modal|task-card)|lists\/)|@\/actions\/|@heroui\/react|lucide-react)/,
          },
          (args) => ({ path: args.path, namespace: "fixture" }),
        );
        b.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => {
          const base = { resolveDir: process.cwd(), loader: "tsx" };
          if (path === "previous-matrix")
            return { ...base, contents: previous("components/eisenhower-matrix.tsx") };
          if (path === "@/lib/task-filters") return { ...base, contents: previous("lib/task-filters.ts") };
          return {
            ...base,
            contents: `
          import {dictionaries} from "./lib/i18n/dictionaries";
          export function useLang(){return {lang:"es",t:dictionaries.es}}
          export function TaskCard(){window.cards++;return null}
          export const FadeIn=({children})=>children, Stagger=FadeIn, StaggerItem=FadeIn;
          export const MoveControls=()=>null, Plus=()=>null, ArrowLeftRight=Plus, Spinner=Plus, TaskFormModal=Plus, TaskToolbar=Plus, ListPills=Plus;
          export const toast={}, moveTaskQuadrant=Plus, reorderTasks=Plus, loadPage=Plus, loadMatrix=Plus;
        `,
          };
        });
      },
    },
  ],
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const size of [50, 500, 5000]) {
    const result = await page.evaluate((size) => {
      const tasks = Array.from({ length: size }, (_, i) => ({
        id: String(i),
        title: "Row " + i,
        status: "pending",
        priority: 4,
        position: i,
        is_urgent: i % 2 === 0,
        is_important: i % 4 < 2,
      }));
      const pages = {};
      for (const [index, key] of ["do", "schedule", "delegate", "eliminate"].entries()) {
        const rows = tasks.filter((_, i) => i % 4 === index);
        pages[key] = { items: rows.slice(0, 20), context: [], pending: rows.length, total: rows.length };
      }
      return window.measure(tasks, pages);
    }, size);
    assert.deepEqual(result, { before: size, after: Math.min(80, size) });
    console.log(JSON.stringify({ size, ...result }));
  }
} finally {
  await browser.close();
}
