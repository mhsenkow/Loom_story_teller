import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { VoteControl } from "../VoteControl";
import { useLoomStore } from "@/lib/store";

const key = "usgs:bar:test";

beforeEach(() => {
  vi.clearAllMocks();
  useLoomStore.setState({
    socialEnabled: true,
    socialVotes: {},
    socialSummary: {
      counts: { [key]: [5, 2, 3] },
      latest: {},
      favorites: [],
      leastLiked: [],
      discussed: [],
      recent: [],
      generatedAt: Date.now(),
    },
  });
});

afterEach(() => {
  cleanup();
});

describe("VoteControl accessibility", () => {
  it("exposes group role, polite live score, pressed toggles, and comment label", () => {
    const castSocialVote = vi.fn(async () => {});
    const openSocialThread = vi.fn();
    useLoomStore.setState({ castSocialVote, openSocialThread });

    render(
      <VoteControl
        socialKey={key}
        meta={{ title: "Quakes by region", link: "https://example.test/q" }}
      />,
    );

    const group = screen.getByRole("group", {
      name: "Community votes for Quakes by region",
    });
    expect(group).toBeInTheDocument();

    const up = screen.getByRole("button", { name: "Upvote — more like this" });
    const down = screen.getByRole("button", { name: "Downvote — fewer like this" });
    expect(up).toHaveAttribute("aria-pressed", "false");
    expect(down).toHaveAttribute("aria-pressed", "false");

    const score = screen.getByLabelText("Score 3; 5 up, 2 down");
    expect(score).toHaveAttribute("aria-live", "polite");
    expect(score).toHaveTextContent("3");

    const comments = screen.getByRole("button", { name: "3 comments — open" });
    expect(comments).toBeInTheDocument();

    fireEvent.click(up);
    expect(castSocialVote).toHaveBeenCalledWith(key, 1, {
      link: "https://example.test/q",
    });

    fireEvent.click(comments);
    expect(openSocialThread).toHaveBeenCalledWith({
      key,
      title: "Quakes by region",
      link: "https://example.test/q",
    });
  });

  it("updates aria-pressed and remove label when already voted, and isolates clicks", () => {
    const castSocialVote = vi.fn(async () => {});
    const parentClick = vi.fn();
    useLoomStore.setState({
      castSocialVote,
      socialVotes: { [key]: -1 },
    });

    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={parentClick}>
        <VoteControl socialKey={key} meta={{ title: "Quakes by region" }} />
      </div>,
    );

    const removeDown = screen.getByRole("button", { name: "Remove your downvote" });
    expect(removeDown).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(removeDown);
    expect(castSocialVote).toHaveBeenCalledWith(key, 0, { link: undefined });
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("renders nothing when community features are disabled", () => {
    useLoomStore.setState({ socialEnabled: false });
    const { container } = render(
      <VoteControl socialKey={key} meta={{ title: "Hidden" }} />,
    );
    expect(container.firstChild).toBeNull();
  });
});
