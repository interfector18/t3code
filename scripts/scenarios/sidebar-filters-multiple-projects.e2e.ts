import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "The sidebar project picker adds and removes projects without closing",
  WEB,
  async ({ t3, screen, browser }) => {
    const alpha = await t3.project("Alpha");
    const beta = await t3.project("Beta");
    const gamma = await t3.project("Gamma");
    const open = await t3.thread({ project: alpha, title: "Alpha work", messages: ["Start"] });
    await t3.thread({ project: beta, title: "Beta work", messages: ["Start"] });
    await t3.thread({ project: gamma, title: "Gamma work", messages: ["Start"] });
    await t3.open(open);

    await screen.getByRole("combobox", "Projects", { exact: true }).tap();
    await screen.getByRole("option", "Alpha", { exact: false }).tap();
    await screen.getByRole("option", "Beta", { exact: false }).tap();
    await browser.keyboard.press("Escape");
    await expect(screen.getByRole("combobox", "Projects:", { exact: false })).toBeVisible();
    await expect(screen.getByRole("button", "Alpha work", { exact: false }).first()).toBeVisible();
    await expect(screen.getByRole("button", "Beta work", { exact: false }).first()).toBeVisible();
    await expect(screen.getByText("Gamma work", { exact: true })).not.toBeVisible();

    await screen.getByRole("combobox", "Projects:", { exact: false }).tap();
    await screen.getByRole("option", "Beta", { exact: false }).tap();
    await browser.keyboard.press("Escape");
    await expect(screen.getByRole("combobox", "Projects: Alpha", { exact: true })).toBeVisible();
    await expect(screen.getByText("Beta work", { exact: true })).not.toBeVisible();
  },
);
