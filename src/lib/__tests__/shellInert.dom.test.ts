import { afterEach, describe, expect, it } from "vitest";
import { syncShellInertNow } from "../shellInert";

describe("shellInert", () => {
  afterEach(() => {
    document.querySelectorAll("[data-loom-shell-inertible]").forEach((el) => el.removeAttribute("inert"));
    document.body.innerHTML = "";
  });

  it("sets inert on shell chrome when aria-modal is present", () => {
    document.body.innerHTML = `
      <div data-loom-shell-inertible id="chrome">Chrome</div>
      <div role="dialog" aria-modal="true">Modal</div>
    `;
    syncShellInertNow();
    expect(document.getElementById("chrome")?.hasAttribute("inert")).toBe(true);
    document.querySelector('[role="dialog"]')?.remove();
    syncShellInertNow();
    expect(document.getElementById("chrome")?.hasAttribute("inert")).toBe(false);
  });

  it("does not set inert on a container that holds an open modal", () => {
    document.body.innerHTML = `
      <div data-loom-shell-inertible id="side">Sidebar</div>
      <div data-loom-shell-inertible id="foot">
        <div role="dialog" aria-modal="true">Palette</div>
      </div>
    `;
    syncShellInertNow();
    expect(document.getElementById("side")?.hasAttribute("inert")).toBe(true);
    expect(document.getElementById("foot")?.hasAttribute("inert")).toBe(false);
    document.querySelector('[role="dialog"]')?.remove();
    syncShellInertNow();
    expect(document.getElementById("side")?.hasAttribute("inert")).toBe(false);
  });
});