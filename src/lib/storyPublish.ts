// Publish / take down share stories on the Loom Worker (POST/DELETE /api/stories).
// Split from socialExport so this only loads when someone makes a share link.

import type { PublishStoryRequest, StoryPayload } from "./workerCatalogPolicy";

export type PublishStoryResult = {
  url: string;
  id: string;
  /** Keep on the publishing device; deleteStoryFromWorker needs it. */
  deleteToken?: string;
  hasData?: boolean;
  error?: string;
};

export type PublishStoryInput = {
  /** Structured page text (preferred; the Worker renders the page). */
  story?: StoryPayload;
  /** @deprecated legacy HTML page; omitted from the request when `story` is set. */
  html?: string;
  title?: string;
  /** 1200×627 link-card image (og:image / twitter:image). */
  ogImageDataUrl?: string | null;
  /** Full-resolution figure for the page body. */
  figImageDataUrl?: string | null;
  /** Extra figures for carousel stories. */
  images?: { dataUrl: string; alt?: string; caption?: string; openUrl?: string }[];
  /** Optional data lineage companion (capped JSON) stored at `/s/{id}.data`. */
  data?: unknown;
};

/** Request body for POST /api/stories (exported for tests). */
export function buildPublishStoryBody(input: PublishStoryInput): Partial<PublishStoryRequest> & { title?: string } {
  const title = (input.story?.title ?? input.title ?? "").trim() || undefined;
  const body: Partial<PublishStoryRequest> & { title?: string } = {};
  if (input.story) body.story = { ...input.story, title: input.story.title || title || "Loom chart" };
  else if (input.html) body.html = input.html;
  if (title) body.title = title;
  if (input.ogImageDataUrl) body.ogImage = input.ogImageDataUrl;
  if (input.figImageDataUrl) body.figImage = input.figImageDataUrl;
  if (input.images?.length) {
    body.slides = input.images
      .filter((im) => typeof im.dataUrl === "string" && im.dataUrl.startsWith("data:image/"))
      .map((im) => ({ dataUrl: im.dataUrl, ...(im.alt ? { alt: im.alt } : {}), ...(im.caption ? { caption: im.caption } : {}), ...(im.openUrl ? { openUrl: im.openUrl } : {}) }));
  }
  if (input.data != null) body.data = input.data;
  return body;
}

const PUBLISH_FAILED = "Couldn’t make a share link — try again, or use Save image instead.";

/** Publish a story to the Loom Worker; returns the public URL or an error message. */
export async function publishStoryToWorker(input: PublishStoryInput): Promise<PublishStoryResult | null> {
  try {
    const { apiUrl } = await import("./openDataCatalog");
    const res = await fetch(apiUrl("/api/stories"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildPublishStoryBody(input)),
    });
    const data = (await res.json().catch(() => ({}))) as {
      url?: string;
      id?: string;
      deleteToken?: string;
      hasData?: boolean;
      error?: string;
    };
    if (!res.ok || !data.url || !data.id) {
      return { url: "", id: "", error: data.error || PUBLISH_FAILED };
    }
    const { toPublicLoomUrl } = await import("./publicOrigin");
    // Never hand recipients a workers.dev / localhost URL (Cap API host).
    return {
      url: toPublicLoomUrl(data.url),
      id: data.id,
      hasData: !!data.hasData,
      ...(data.deleteToken ? { deleteToken: data.deleteToken } : {}),
    };
  } catch {
    return { url: "", id: "", error: "Couldn’t reach the publish service" };
  }
}

/** Take a published story down with the token returned at publish time. */
export async function deleteStoryFromWorker(id: string, deleteToken: string): Promise<{ ok: boolean; error?: string }> {
  if (!/^[a-z0-9]{8,32}$/i.test(id) || !deleteToken) return { ok: false, error: "Not a Loom story link" };
  try {
    const { apiUrl } = await import("./openDataCatalog");
    const res = await fetch(apiUrl(`/api/stories/${id}`), {
      method: "DELETE",
      headers: { "X-Loom-Delete-Token": deleteToken },
    });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error || (res.status === 404 ? "Already removed" : "Couldn’t remove the link") };
  } catch {
    return { ok: false, error: "Couldn’t reach the publish service" };
  }
}
