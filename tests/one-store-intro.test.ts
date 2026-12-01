import { describe, expect, it } from "vitest";
import { modelIntro } from "@/lib/seo/countryCopy";

/** Austria and Belgium have one Apple Store each: the model page's first sentence must read as English either way. */
describe("model page intro in a one-store country", () => {
  it("says the store lists it, not '1 of 1 Apple Stores … list'", () => {
    expect(modelIntro("be", "duo", 1)).toMatch(/^At this minute the Apple Store in Belgium \*\*lists\*\* the iPhone Duo for pickup/);
    expect(modelIntro("be", "duo", 1)).not.toMatch(/1 of 1/);
  });
  it("says it does not list it", () => {
    expect(modelIntro("at", "duo", 0)).toMatch(/^At this minute the Apple Store in Austria does \*\*not\*\* list the iPhone Duo/);
  });
  it("countries with several stores read as before", () => {
    expect(modelIntro("us", "duo", 0)).toMatch(/^At this minute \*\*none\*\* of the \d+ Apple Stores/);
    expect(modelIntro("us", "duo", 3)).toMatch(/^At this minute \*\*3 of \d+\*\* Apple Stores/);
  });
});
