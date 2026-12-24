import * as common from "./common";
import * as tasks from "./tasks";
import * as calendar from "./calendar";
import * as chains from "./chains";
import * as notifications from "./notifications";
import * as focus from "./focus";

export type Lang = "es" | "en";
export const LANG_COOKIE = "tasks-lang";

const es = {
  ...common.es,
  ...tasks.es,
  ...calendar.es,
  ...chains.es,
  ...notifications.es,
  ...focus.es,
};

const en = {
  ...common.en,
  ...tasks.en,
  ...calendar.en,
  ...chains.en,
  ...notifications.en,
  ...focus.en,
};

export type Dictionary = typeof es;
export const dictionaries: Record<Lang, Dictionary> = { es, en };
