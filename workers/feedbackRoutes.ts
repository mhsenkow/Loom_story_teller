// =================================================================
// feedbackRoutes — /api/feedback (GitHub issue submission)
// =================================================================
// Extracted from catalog-proxy.ts (LOOM 5.02). Optional screenshots
// are persisted via storyPut (preferring R2 over KV when bound).
// =================================================================

import { validateOgImageBytes } from "../src/lib/workerCatalogPolicy";
import { storyId } from "./storyRoutes";
import {
  STORY_TTL_SECONDS,
  UA,
  clientIp,
  hasStoryStorage,
  json,
  parseJsonBody,
  rateLimitAllow,
  storyMutationAuthorized,
  storyPut,
  type Env,
} from "./workerHttp";

const GITHUB_REPO = "mhsenkow/Loom_story_teller";
const MAX_FEEDBACK_POST_BYTES = 512 * 1024;

/** GitHub issue body: inline code so @mentions and [links] don't fire. */
export function githubInlineField(s: string): string {
  const safe = s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/@/g, "@\u200b").replace(/\[/g, "\\[");
  return `\`${safe}\``;
}

export async function handleFeedback(request: Request, env: Env): Promise<Response> {
  if (!(await storyMutationAuthorized(request, env))) {
    return json({ error: "Forbidden origin" }, 403);
  }

  const ip = clientIp(request);
  if (!(await rateLimitAllow(env, "feedback", ip, 5, 60 * 60 * 1000))) {
    return json({ error: "Too many notes — try again later" }, 429);
  }

  if (!env.GITHUB_TOKEN) {
    return json(
      {
        error:
          "Feedback API not configured. Set GITHUB_TOKEN on the Worker (wrangler secret put GITHUB_TOKEN).",
      },
      503,
    );
  }

  const parsed = await parseJsonBody(request, MAX_FEEDBACK_POST_BYTES);
  if (!parsed.ok) return parsed.response;
  const payload = parsed.data as {
    title?: string;
    body?: string;
    imageBase64?: string | null;
    href?: string;
    kind?: string;
  };

  const title = (payload.title || "Loom feedback").trim().slice(0, 200);
  let body = (payload.body || "(no description)").trim().slice(0, 50_000);
  const kind = (payload.kind || "feedback").trim().slice(0, 40);
  const href = (payload.href || "").trim().slice(0, 500);

  const meta = [
    `**Kind:** ${githubInlineField(kind)}`,
    href ? `**Page:** ${githubInlineField(href)}` : null,
    `**Source:** loom.ibm.io web feedback`,
  ]
    .filter(Boolean)
    .join("\n");

  body = `${body}\n\n---\n${meta}`;

  if (payload.imageBase64?.trim()) {
    const b64 = payload.imageBase64.startsWith("data:")
      ? payload.imageBase64.slice(payload.imageBase64.indexOf(",") + 1)
      : payload.imageBase64;
    let linked = false;
    if (hasStoryStorage(env) && b64.length <= 400_000) {
      try {
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        if (bin.length > 0 && validateOgImageBytes("image/png", bin)) {
          const imgId = storyId().slice(0, 12);
          await storyPut(env, `s:${imgId}:img`, bin, {
            expirationTtl: STORY_TTL_SECONDS,
            metadata: { contentType: "image/png" },
          });
          const host = new URL(request.url).origin;
          body += `\n\n![screenshot](${host}/s/${imgId}.img)`;
          linked = true;
        }
      } catch {
        /* invalid base64 */
      }
    }
    if (!linked) {
      body += "\n\n_(Screenshot omitted — stored feedback images require LOOM_R2 or LOOM_STORIES KV and a valid PNG.)_";
    }
  }

  if (body.length > 65_536) {
    body = `${body.slice(0, 65_400)}\n\n_(Body truncated for GitHub API limit.)_`;
  }

  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/issues`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": UA,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title,
      body,
      labels: ["feedback", "web"],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    return json({ error: `GitHub ${res.status}: ${text.slice(0, 400)}` }, 502);
  }

  const issue = (await res.json()) as { html_url?: string };
  if (!issue.html_url) return json({ error: "No issue URL returned" }, 502);
  return json({ url: issue.html_url });
}
