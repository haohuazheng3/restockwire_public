/**
 * French Canada reads the Apple HomeView in French (2026-12-07): the desk and wall styles and the four finishes
 * follow apple.com/ca/fr, in page chips, stock tables and push titles alike.
 */
import { describe, expect, it } from "vitest";
import { colorLabel, configLabel, productLabel, storageLabel } from "@/lib/i18n/places";
import { configText } from "@/lib/push/payload";

describe("Apple HomeView, French names", () => {
  it("translates both styles and the new finishes", () => {
    expect(storageLabel("Tabletop", "fr-CA")).toBe("De table");
    expect(storageLabel("Wall-mounted", "fr")).toBe("Montage mural");
    expect(colorLabel("Rose Pink", "fr-CA")).toBe("Rose");
    expect(colorLabel("Space Gray", "fr")).toBe("Gris cosmique");
    expect(configLabel({ storage: "Tabletop", color: "Starlight" }, "fr-CA")).toBe("De table Comète");
  });

  it("keeps capacities, and every English label, as they were", () => {
    expect(storageLabel("128GB", "fr-CA")).toBe("128GB");
    expect(configLabel({ storage: "Tabletop", color: "Starlight" }, "en")).toBe("Tabletop Starlight");
    expect(configLabel({ storage: "512GB", color: "Star White" }, "fr-CA")).toBe("512GB Blanc stellaire");
  });

  it("puts French words in a French push title", () => {
    expect(configText({ model: "Apple HomeView", storage: "Tabletop", color: "Space Gray" }, "fr-CA")).toBe("Apple HomeView De table Gris cosmique");
  });

  it("gives the breadcrumb the same French name as the heading", () => {
    expect(productLabel("Apple HomeView Tabletop Rose Pink", "fr-CA")).toBe("Apple HomeView De table Rose");
    expect(productLabel("Apple HomeView Wall-mounted", "fr")).toBe("Apple HomeView Montage mural");
    expect(productLabel("iPhone Duo 512GB Star White", "fr-CA")).toBe("iPhone Duo 512GB Blanc stellaire");
    expect(productLabel("Apple HomeView Tabletop Rose Pink", "en")).toBe("Apple HomeView Tabletop Rose Pink");
    expect(productLabel("Apple TV 4K", "fr")).toBe("Apple TV 4K");
  });
});
