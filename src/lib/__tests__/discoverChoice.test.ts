import { describe, expect, it } from "vitest";
import {
  choiceForDiscoverKind,
  discoverChoiceUsesModal,
  faviconForHomepage,
  filterDiscoverChoices,
  groupDiscoverChoices,
  officialUsDataBadge,
} from "../discoverChoice";

describe("discover choice lists", () => {
  it("opens a full picker once a menu passes 20 items", () => {
    expect(discoverChoiceUsesModal(20)).toBe(false);
    expect(discoverChoiceUsesModal(21)).toBe(true);
  });

  it("leads with USAFacts, Data.gov, Treasury, spending, Census, and FEMA", () => {
    const states = choiceForDiscoverKind("usafacts_states", "US States (USAFacts)");
    const economy = choiceForDiscoverKind("usafacts_nation", "US Economy (USAFacts)");
    const debt = choiceForDiscoverKind("debt", "US National Debt");
    const spending = choiceForDiscoverKind("fed_spending", "Federal Agency Spending");
    const fema = choiceForDiscoverKind("fema", "FEMA Disasters");
    const cities = choiceForDiscoverKind("pack:us-cities", "US cities by population");
    const quakes = choiceForDiscoverKind("usgs", "USGS Quakes");

    expect(states.badge).toBe("USAFacts");
    expect(economy.badge).toBe("USAFacts");
    expect(states.description).toMatch(/Census/);
    expect(states.featured).toBe(true);
    expect(debt.badge).toBe("US Treasury");
    expect(spending.badge).toBe("USAspending");
    expect(fema.badge).toBe("OpenFEMA");
    expect(cities.badge).toBe("US Census");
    expect(cities.description).toMatch(/cities/);
    expect(quakes.featured).toBeFalsy();
    expect(quakes.group).toBe("Earth & climate");

    const { featured, groups } = groupDiscoverChoices([states, quakes, debt]);
    expect(featured.map((option) => option.value)).toEqual(["usafacts_states", "debt"]);
    expect(groups.map((group) => group.name)).toEqual(["Earth & climate"]);
  });

  it("uses the publisher icon, not a mirrored CSV host", () => {
    expect(faviconForHomepage("https://usafacts.org/mcp/")).toContain("domain=usafacts.org");
    expect(officialUsDataBadge("https://catalog.data.gov/dataset")).toBe("Data.gov");
    const oil = choiceForDiscoverKind("pack:brent-oil", "Brent crude oil price");
    expect(oil.homepage).toBe("https://www.eia.gov/");
    expect(oil.featured).toBeFalsy();
  });

  it("searches names, descriptions, and badges", () => {
    const states = choiceForDiscoverKind("usafacts_states", "US States (USAFacts)");
    const hits = filterDiscoverChoices([states, choiceForDiscoverKind("usgs", "USGS Quakes")], "poverty");
    expect(hits.map((option) => option.value)).toEqual(["usafacts_states"]);
  });
});
