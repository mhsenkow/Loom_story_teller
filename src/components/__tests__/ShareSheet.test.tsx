import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const png = new Blob(["png"], { type: "image/png" });

vi.mock("@/lib/sharePreviewCache", () => ({
  peekSharePreview: () => png,
  sharePreviewKeyFromStore: (id: string) => `key-${id}`,
  warmSharePreview: async () => png,
}));
vi.mock("@/lib/linkCard", () => ({
  renderActiveLinkCard: vi.fn(async () => ({
    blob: new Blob(["jpg"], { type: "image/jpeg" }),
    dataUrl: "data:image/jpeg;base64,/9j/AA==",
    width: 1200,
    height: 627,
    type: "image/jpeg",
    usedFallback: false,
  })),
}));
vi.mock("@/lib/capturePlatformPng", () => ({ capturePlatformPng: vi.fn(async () => png) }));
vi.mock("@/lib/download", () => ({
  downloadBlob: vi.fn(async () => "saved"),
  savedToast: () => null,
}));
vi.mock("@/lib/storyPublish", async (orig) => ({
  ...(await orig<typeof import("@/lib/storyPublish")>()),
  publishStoryToWorker: vi.fn(async () => ({ url: "https://loom.ibm.io/s/abc123", id: "abc123", deleteToken: "tok", hasData: true })),
  deleteStoryFromWorker: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/socialExport", async (orig) => ({
  ...(await orig<typeof import("@/lib/socialExport")>()),
  copyTextToClipboard: vi.fn(async () => true),
  copyTextPromiseToClipboard: vi.fn(async (p: Promise<string>) => {
    await p;
    return true;
  }),
}));

import { ShareSheet } from "../ShareSheet";
import { renderActiveLinkCard } from "@/lib/linkCard";
import { useLoomStore } from "@/lib/store";
import { downloadBlob } from "@/lib/download";
import { copyTextPromiseToClipboard, copyTextToClipboard } from "@/lib/socialExport";
import { deleteStoryFromWorker, publishStoryToWorker } from "@/lib/storyPublish";

beforeEach(() => {
  localStorage.clear();
  useLoomStore.getState().reset();
  useLoomStore.setState({
    activeChart: { id: "c1", kind: "bar", title: "name sized by total", subtitle: "", score: 1, spec: {}, xField: "name", yField: "total", colorField: null },
    selectedFile: { path: "/data/chicago_crime_2024.csv", name: "chicago_crime_2024.csv", extension: "csv", row_count: 3, size_bytes: 10 },
    sampleRows: { columns: ["name", "total"], types: ["VARCHAR", "DOUBLE"], rows: [["THEFT", 386], ["BATTERY", 290], ["ASSAULT", 150]], total_rows: 3 },
    shareSheetOpen: true,
  } as never);
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
  window.open = vi.fn(() => ({}) as Window);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete (navigator as { share?: unknown }).share;
});

async function openDestinations() {
  render(<ShareSheet />);
  const share = await screen.findByRole("button", { name: "Share" });
  await waitFor(() => expect(share).not.toBeDisabled());
  fireEvent.click(share);
  const where = await screen.findByRole("group", { name: "Where to share" });
  // Publishing has finished once the link actions show.
  await within(where).findByRole("button", { name: "Copy Markdown" }, { timeout: 3000 });
  return where;
}

it("says the link is public before the Share tap", async () => {
  render(<ShareSheet />);
  expect(await screen.findByText("Frozen snapshot (90-day) · anyone with the link")).toBeInTheDocument();
});

it("features LinkedIn, X and WhatsApp; Mastodon, SeenU and Bluesky sit under More places", async () => {
  const where = await openDestinations();
  const featured = within(where).getByRole("group", { name: "Featured" });
  const names = within(featured).getAllByRole("button").map((b) => b.querySelector("span")?.textContent);
  expect(names).toEqual(expect.arrayContaining(["LinkedIn", "X", "WhatsApp"]));
  expect(names).not.toContain("Mastodon");
  fireEvent.click(within(where).getByRole("button", { name: /More places/ }));
  const labels = within(where).getAllByRole("button").map((b) => b.querySelector("span")?.textContent?.replace(/[▸▾]/g, "").trim());
  expect(labels).toEqual(expect.arrayContaining(["Mastodon", "SeenU", "Bluesky", "Threads", "Instagram", "Facebook", "Reddit", "Telegram", "Email"]));
  expect(within(where).getByRole("button", { name: /LinkedIn (link card|image post)/ })).toBeInTheDocument();
});

it("publishes the structured story: insight caption, alt, source and both images", async () => {
  await openDestinations();
  await waitFor(() => expect(publishStoryToWorker).toHaveBeenCalledTimes(1));
  const input = vi.mocked(publishStoryToWorker).mock.calls[0]![0];
  expect(input.html).toBeUndefined();
  expect(input.ogImageDataUrl).toBe("data:image/jpeg;base64,/9j/AA==");
  expect(input.figImageDataUrl).toMatch(/^data:image\/png;base64,/);
  expect(input.story?.description).toBe("THEFT leads at 386 (47%). Name sized by total. Source: Chicago crime 2024");
  expect(input.story?.alt).toContain("THEFT");
  expect(input.story?.sourceLabel).toBe("Chicago crime 2024");
  expect(input.story?.footnote).toMatch(/^Data: Chicago crime 2024 · /);
});

it("hands SeenU a saved 4:5 image and the copied caption on desktop, then opens it", async () => {
  const where = await openDestinations();
  fireEvent.click(within(where).getByRole("button", { name: /More places/ }));
  const seenu = within(where).getByRole("button", { name: /SeenU/ });
  await waitFor(() => expect(seenu).not.toBeDisabled());
  fireEvent.click(seenu);
  await screen.findByText("Finish on SeenU");
  expect(copyTextToClipboard).toHaveBeenCalledWith(expect.stringContaining("https://loom.ibm.io/s/abc123"));
  expect(downloadBlob).toHaveBeenCalledWith(png, expect.stringMatching(/-seenu\.png$/));
  expect(window.open).toHaveBeenCalledWith("https://seenu.io/", "_blank", "noopener,noreferrer");
});

it("swaps to no link when Include data is toggled, and back to the first link when toggled back", async () => {
  const where = await openDestinations();
  expect(publishStoryToWorker).toHaveBeenCalledTimes(1);
  const x = within(within(where).getByRole("group", { name: "Featured" })).getByRole("button", { name: /^X/ });
  await waitFor(() => expect(x).not.toBeDisabled());
  const checkbox = screen.getByLabelText(/Include data with public link/i);
  fireEvent.click(checkbox);
  // A different option set has no link yet, so link destinations disable immediately.
  await waitFor(() => expect(x).toBeDisabled());
  fireEvent.click(checkbox);
  await waitFor(() => expect(x).not.toBeDisabled());
  expect(publishStoryToWorker).toHaveBeenCalledTimes(1);
});

it("reuses the published link when the sheet is reopened", async () => {
  await openDestinations();
  await waitFor(() => expect(publishStoryToWorker).toHaveBeenCalledTimes(1));
  cleanup();
  render(<ShareSheet />);
  expect(await screen.findByText("Reusing your frozen snapshot (90-day) · anyone with the link")).toBeInTheDocument();
  const share = screen.getByRole("button", { name: "Share" });
  await waitFor(() => expect(share).not.toBeDisabled());
  fireEvent.click(share);
  await screen.findByRole("group", { name: "Where to share" });
  expect(publishStoryToWorker).toHaveBeenCalledTimes(1);
});

it("Copy link writes to the clipboard even when navigator.share exists", async () => {
  const share = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "share", { value: share, configurable: true });
  const where = await openDestinations();
  const copy = await within(where).findByRole("button", { name: "Copy link" });
  fireEvent.click(copy);
  await waitFor(() => expect(copyTextPromiseToClipboard).toHaveBeenCalled());
  await expect(vi.mocked(copyTextPromiseToClipboard).mock.calls[0]![0]).resolves.toBe("https://loom.ibm.io/s/abc123");
  expect(await within(where).findByRole("button", { name: "Link copied" })).toBeInTheDocument();
  expect(share).not.toHaveBeenCalled();
});

it("copies a one-line Markdown link and a linked-image embed", async () => {
  const where = await openDestinations();
  fireEvent.click(await within(where).findByRole("button", { name: "Copy Markdown" }));
  await waitFor(() => expect(copyTextToClipboard).toHaveBeenCalledWith("[Name sized by total](https://loom.ibm.io/s/abc123)"));
  fireEvent.click(within(where).getByRole("button", { name: "Copy embed" }));
  await waitFor(() =>
    expect(copyTextToClipboard).toHaveBeenCalledWith(expect.stringMatching(/^<a href="https:\/\/loom\.ibm\.io\/s\/abc123"><img src="https:\/\/loom\.ibm\.io\/s\/abc123\.jpg" alt="/)),
  );
});

it("deletes the link with the stored token and forgets it", async () => {
  const where = await openDestinations();
  fireEvent.click(await within(where).findByRole("button", { name: "Delete link" }));
  await waitFor(() => expect(deleteStoryFromWorker).toHaveBeenCalledWith("abc123", "tok"));
  await within(where).findByRole("button", { name: "Try the link again" });
  expect(localStorage.getItem("loom-share-history-v1")).toBeNull();
});

it("caption is editable and the counters follow it", async () => {
  render(<ShareSheet />);
  const box = (await screen.findByLabelText("Caption")) as HTMLTextAreaElement;
  expect(box.value.split("\n")[0]).toBe("THEFT leads at 386 (47%).");
  fireEvent.change(box, { target: { value: "x".repeat(300) } });
  expect(screen.getByText(/^X \d+\/280$/).className).toContain("warning");
});

it("builds the link card on open with headline, insight, source and date", async () => {
  render(<ShareSheet />);
  await waitFor(() => expect(renderActiveLinkCard).toHaveBeenCalled());
  const meta = vi.mocked(renderActiveLinkCard).mock.calls[0]![0];
  expect(meta.headline).toBe("Name sized by total");
  expect(meta.insight).toBe("THEFT leads at 386 (47%)");
  expect(meta.source).toBe("Chicago crime 2024");
  expect(meta.date).toBeInstanceOf(Date);
  expect(publishStoryToWorker).not.toHaveBeenCalled();
  expect(await screen.findByLabelText("How the link unfurls")).toHaveTextContent("loom.ibm.io");
});

it("shows Retry instead of letterboxing when the card falls back", async () => {
  vi.mocked(renderActiveLinkCard).mockRejectedValueOnce(new Error("boom"));
  render(<ShareSheet />);
  expect(await screen.findByText(/Card fell back to screen frame/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(renderActiveLinkCard).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByText(/Card fell back/)).toBeNull());
});

it("opens LinkedIn chart card synchronously on desktop Featured click before copying caption", async () => {
  const order: string[] = [];
  vi.mocked(window.open).mockImplementation(() => {
    order.push("open");
    return {} as Window;
  });
  vi.mocked(copyTextToClipboard).mockImplementation(async () => {
    order.push("copy");
    return true;
  });
  const where = await openDestinations();
  const featured = within(where).getByRole("group", { name: "Featured" });
  const liBtn = within(featured).getByRole("button", { name: /^LinkedIn/ });
  await waitFor(() => expect(liBtn).not.toBeDisabled());
  fireEvent.click(liBtn);
  expect(order[0]).toBe("open");
  expect(window.open).toHaveBeenCalledWith(
    expect.stringContaining("https://www.linkedin.com/sharing/share-offsite/?url="),
    "_blank",
    "noopener,noreferrer",
  );
  await waitFor(() => expect(copyTextToClipboard).toHaveBeenCalled());
});

it("shows Finish on LinkedIn handoff with saved PNG fallback for the image-post row", async () => {
  vi.mocked(window.open).mockClear();
  const where = await openDestinations();
  const imgBtn = within(where).getByRole("button", { name: /LinkedIn image post/ });
  fireEvent.click(imgBtn);
  expect(await screen.findByText("Finish on LinkedIn")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open LinkedIn" })).toHaveAttribute(
    "href",
    "https://www.linkedin.com/feed/?shareActive=true",
  );
  expect(screen.getByRole("link", { name: "Open with link card" })).toHaveAttribute(
    "href",
    expect.stringContaining("https://www.linkedin.com/sharing/share-offsite/?url="),
  );
  expect(window.open).not.toHaveBeenCalled();
  expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/-linkedin\.png$/));
});
