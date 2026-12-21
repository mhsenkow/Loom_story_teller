// =================================================================
// DiscoverStoryCard — an evidence-led story with an editable chart.
// =================================================================

"use client";

import { memo, useMemo } from "react";
import { ChartCard } from "./ChartCard";
import { discoverSourceBrief, type DiscoverStory } from "@/lib/discoverStories";
import { SOURCE_BY_KIND, type SourceKind } from "@/lib/sourceRegistry";
import {
  discoverChartLabel,
  discoverChartSettings,
  discoverEvidence,
  discoverFreshnessBadge,
} from "@/lib/discoverPresentation";
import { discoverFreshness } from "@/lib/discoverFreshness";
import { readableDiscoverText, discoverFieldLabel } from "@/lib/discoverEditorial";
import { DISCOVER_FAMILIES, discoverFamily } from "@/lib/discoverChartCatalog";
import { feedRef } from "@/lib/sourceRef";
import { isDiscoverPackKind } from "@/lib/discoverPacks";
import { SourcePrefMenu, useSourcePref } from "./SourcePrefControls";
import type { DiscoverFlowTier } from "@/lib/discoverFlowLayout";
import { VoteControl } from "./VoteControl";
import { useLoomStore } from "@/lib/store";
import { socialKey, socialLinkFor } from "@/lib/socialKey";
import { formatSocialAgo } from "@/lib/socialRank";
import { collectionAlive } from "@/lib/collections";

const SETTINGS_VISIBLE = 2;

export const DiscoverStoryCard = memo(function DiscoverStoryCard({
  story,
  featured = false,
  tier = "standard",
  opening = false,
  disabled = false,
  onOpen,
  onInspect,
  groupId,
  variants,
  onChooseVariant,
  onFilterCategory,
  onFilterSource,
  now,
}: {
  story: DiscoverStory;
  featured?: boolean;
  tier?: DiscoverFlowTier;
  opening?: boolean;
  disabled?: boolean;
  onOpen: (story: DiscoverStory) => void;
  onInspect: (story: DiscoverStory) => void;
  groupId?: string;
  variants?: DiscoverStory[];
  onChooseVariant?: (groupId: string, storyId: string, chartKind: string) => void;
  onFilterCategory?: (category: string) => void;
  onFilterSource?: (sourceKind: string) => void;
  now?: number;
}) {
  const brief = discoverSourceBrief(story.kind);
  const evidence = useMemo(() => discoverEvidence(story), [story]);
  const freshnessBadge = useMemo(() => discoverFreshnessBadge(story), [story]);
  const freshnessBadgeClass =
    freshnessBadge.tier === "live"
      ? "border-loom-success/40 bg-loom-success/10 text-loom-success"
      : freshnessBadge.tier === "daily"
        ? "border-loom-accent/40 bg-loom-accent/10 text-loom-accent"
        : "border-loom-border bg-loom-elevated text-loom-muted";
  const settings = useMemo(
    () => discoverChartSettings(story.chart),
    [story.chart],
  );
  const visibleSettings = settings.slice(0, SETTINGS_VISIBLE);
  const hiddenSettings = settings.length - visibleSettings.length;
  const freshness = discoverFreshness(story, now);
  const sourceRef = isDiscoverPackKind(story.kind) ? story.kind : feedRef(story.kind);
  const pref = useSourcePref(sourceRef);
  const clock = now ?? Date.now();
  const recentlyUpdated =
    story.dataChangedAt != null &&
    story.dataChangedAt <= clock + 60_000 &&
    clock - story.dataChangedAt < 900_000;
  const fields = [
    discoverFieldLabel(story.chart.xField),
    story.chart.yField ? discoverFieldLabel(story.chart.yField) : "count",
    story.chart.sizeField ? discoverFieldLabel(story.chart.sizeField) : null,
  ]
    .filter(Boolean)
    .join(" × ");
  const metaTitle = [
    DISCOVER_FAMILIES[discoverFamily(story.chartKind)].prompt,
    freshness.title,
    `${evidence.cached ? "Saved snapshot · " : ""}${evidence.coverage}`,
    evidence.period,
  ]
    .filter(Boolean)
    .join("\n");
  const hasVariants = !!(variants && variants.length > 1 && groupId);
  const measureUnit = story.chart.yField
    ? SOURCE_BY_KIND[story.kind as SourceKind]?.units?.[story.chart.yField]
    : undefined;
  const otherWays = hasVariants && (featured || tier === "lead")
    ? variants!.filter((variant) => variant.id !== story.id).slice(0, 2)
    : [];
  const voteFeed = story.metricSourceKinds?.[0] ?? story.kind;
  const votePath = story.streamPath.startsWith("metric://")
    ? `stream://${voteFeed}`
    : story.streamPath;
  const key = useMemo(() => socialKey(voteFeed, story.chart), [voteFeed, story.chart]);
  const socialMeta = useMemo(
    () => ({ title: story.hook, link: socialLinkFor(votePath, story.fileName, story.chart) }),
    [story.hook, votePath, story.fileName, story.chart],
  );
  const latest = useLoomStore((s) => (s.socialEnabled ? s.socialSummary?.latest[key] : undefined));
  const openThread = useLoomStore((s) => s.openSocialThread);
  const metricFeeds = story.metricSourceKinds?.length ?? 0;
  const showTwoFeedsBadge = metricFeeds >= 2;
  return (
    <article
      className={`discover-story relative discover-tier-${tier} ${featured ? "discover-story-featured" : ""} ${pref.reaction === "hide" ? "opacity-60" : ""}`}
      data-source-ref={sourceRef}
      data-tier={tier}
    >
      <button
        type="button"
        className="discover-story-open"
        onClick={() => onOpen(story)}
        disabled={disabled}
        aria-label={`Open chart: ${story.hook}`}
        aria-busy={opening}
      >
        <div className="discover-story-preview">
          <ChartCard
            rec={story.chart}
            data={story.sample}
            isActive={false}
            onClick={() => onOpen(story)}
            previewOnly
            hero={featured || tier === "lead"}
            yUnit={measureUnit ?? null}
          />
          <span className="discover-story-kind inline-flex items-center gap-1 rounded-full border border-loom-border bg-loom-surface/90 px-2 py-0.5 text-[10px] font-medium tracking-wide text-loom-text shadow-sm backdrop-blur-sm">
            {discoverChartLabel(story.chartKind)}
          </span>
          {featured && <span className="discover-story-spotlight">Worth a closer look</span>}
          {story.chart.analysisPreset && (
            <span className="discover-story-analysis-chip">
              {story.chart.analysisPreset.forecast ? "Forecast" : ""}
              {story.chart.analysisPreset.forecast && story.chart.analysisPreset.anomaly ? " · " : ""}
              {story.chart.analysisPreset.anomaly ? "Anomaly" : ""}
            </span>
          )}
          {showTwoFeedsBadge && (
            <span className="discover-story-metric-chip">Two feeds</span>
          )}
          {recentlyUpdated && (
            <span className="discover-story-updated" title="Updated data">
              <span className="sr-only">Updated data</span>
            </span>
          )}
          <span className="discover-story-cta" aria-hidden>
            {opening ? "Opening…" : "Open ↗"}
          </span>
        </div>
        <div className="discover-story-copy">
          <div className="flex items-center justify-between gap-2 mb-0.5">
            <p className="discover-story-eyebrow truncate" title={fields}>
              {pref.reaction === "love" && (
                <span className="text-loom-accent" title="You love this source" aria-hidden>
                  ♥{" "}
                </span>
              )}
              {story.category}{" "}
              <span aria-hidden> / </span> {story.fileName}
            </p>
            <span
              className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-1.5 py-0 text-[10px] font-medium uppercase tracking-wider leading-4 ${freshnessBadgeClass}`}
              data-freshness-tier={freshnessBadge.tier}
              title={`${freshnessBadge.label} feed · ${freshness.title}`}
            >
              {freshnessBadge.tier === "live" && (
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-loom-success" aria-hidden />
              )}
              {freshnessBadge.label}
            </span>
          </div>
          <h3>{story.hook}</h3>
          <p className="discover-story-blurb">{story.blurb}</p>
          <div
            className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums text-loom-muted"
            aria-label="Evidence summary"
          >
            <span className="inline-flex items-center rounded border border-loom-border/80 bg-loom-elevated/70 px-1.5 py-0.5 text-loom-text font-medium">
              {evidence.shortCoverage}
            </span>
            {evidence.period && (
              <span className="truncate max-w-[14rem]" title={evidence.period}>
                {evidence.period}
              </span>
            )}
          </div>
          {measureUnit && story.chart.yField && (
            <p className="discover-story-unit">
              {discoverFieldLabel(story.chart.yField)} · {measureUnit}
            </p>
          )}
          {story.insight && (
            <div className="discover-story-insight">
              <strong>{story.insight.label}</strong>
              <span>{story.insight.detail}</span>
            </div>
          )}
          {visibleSettings.length > 0 && (
            <ul className="discover-story-settings" aria-label="Chart settings">
              {visibleSettings.map((setting) => (
                <li key={setting}>{setting}</li>
              ))}
              {hiddenSettings > 0 && (
                <li title={settings.slice(SETTINGS_VISIBLE).join(" · ")}>
                  +{hiddenSettings}
                </li>
              )}
            </ul>
          )}
        </div>
      </button>
      {otherWays.length > 0 && (
        <div className="discover-variant-strip" role="group" aria-label="Other ways to see this">
          {otherWays.map((variant) => (
            <button
              key={variant.id}
              type="button"
              className="discover-variant-thumb"
              disabled={disabled}
              title={discoverChartLabel(variant.chartKind)}
              aria-label={`Show ${discoverChartLabel(variant.chartKind)}`}
              onClick={() => onChooseVariant?.(groupId!, variant.id, variant.chartKind)}
            >
              <ChartCard
                rec={variant.chart}
                data={variant.sample}
                isActive={false}
                onClick={() => onChooseVariant?.(groupId!, variant.id, variant.chartKind)}
                previewOnly
                micro
              />
            </button>
          ))}
        </div>
      )}
      <div className="discover-story-social">
        <VoteControl socialKey={key} meta={socialMeta} />
        {latest && (
          <button
            type="button"
            className="discover-story-chatter"
            onClick={() => openThread({ key, title: story.hook, link: socialMeta.link, kind: voteFeed })}
            title={`${latest.name}: ${latest.body}`}
            aria-label={`Open discussion — ${latest.name}: ${latest.body}`}
          >
            <strong aria-hidden>{latest.name}</strong>
            <span aria-hidden> · {formatSocialAgo(latest.at, clock)} · </span>
            <span className="discover-story-chatter-body" aria-hidden>
              “{latest.body}”
            </span>
          </button>
        )}
      </div>
      <div className="discover-story-proof">
        <p className="discover-story-meta" title={metaTitle}>
          <span className={freshness.due ? "discover-freshness-due" : ""}>
            <span className="sr-only">{freshness.label}</span>
            <span aria-hidden>
              {freshness.shortLabel}
              {freshness.due ? " · due" : ""}
            </span>
          </span>
        </p>
        {hasVariants && (
          <label className="discover-story-views">
            <span className="sr-only">{variants!.length} ways to see this</span>
            <select
              aria-label={`Chart perspective for ${story.hook}`}
              value={story.id}
              disabled={disabled}
              onChange={(event) => {
                const next = variants?.find((v) => v.id === event.target.value);
                onChooseVariant?.(groupId!, event.target.value, next?.chartKind ?? story.chartKind);
              }}
            >
              {variants!.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {[
                    discoverChartLabel(variant.chartKind),
                    readableDiscoverText(
                      variant.chart.title,
                      variant.sample.columns,
                    ),
                    ...discoverChartSettings(variant.chart),
                  ].join(" · ")}
                </option>
              ))}
            </select>
            <span aria-hidden className="discover-story-views-count" title={`${variants!.length} ways to see this`}>
              {variants!.length} ways↗
            </span>
          </label>
        )}
        <div className="discover-story-source">
          {onFilterCategory && (
            <button
              type="button"
              onClick={() => onFilterCategory(story.category)}
              disabled={disabled}
              title={`Filter by topic: ${story.category}`}
              aria-label={`Filter by topic ${story.category}`}
            >
              {story.category}
            </button>
          )}
          {onFilterSource && (
            <button
              type="button"
              onClick={() => onFilterSource(story.kind)}
              disabled={disabled}
              title={`Filter by source: ${story.fileName}`}
              aria-label={`Filter by source ${story.fileName}`}
            >
              {story.fileName}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const st = useLoomStore.getState();
              const piece = { kind: "chart" as const, id: story.id, name: story.hook };
              const living = st.dataLibrary.collections.filter((c) => collectionAlive(c));
              const latest = [...living].sort((a, b) => b.touchedAt - a.touchedAt)[0];
              if (latest) {
                st.addCollectionPiece(latest.id, piece);
                st.setToast(`Saved chart to “${latest.intent}”`);
              } else {
                st.createCollection({ intent: story.hook.slice(0, 60), span: 3, pieces: [piece] });
                st.setToast(`Saved chart to a new collection`);
              }
            }}
            disabled={disabled}
            title="Save this chart to a collection"
            aria-label={`Save chart to collection: ${story.hook}`}
          >
            Save chart
          </button>
          <button
            type="button"
            onClick={() => onInspect(story)}
            disabled={disabled}
            title={`${brief.tldr}\n${brief.credit}`}
          >
            <span className="sr-only">Source &amp; data</span>
            <span aria-hidden>Source</span>
          </button>
          <SourcePrefMenu
            sourceRef={sourceRef}
            label={brief.label}
            actions={["love", "less", "hide", "save"]}
            triggerClassName="discover-story-more"
          />
        </div>
      </div>
    </article>
  );
});
