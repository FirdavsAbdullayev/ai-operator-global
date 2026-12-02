import { describe, it, expect } from "vitest";
import { initialPlans, activationPhone } from "./operator-plans";
describe("Initial commercial rules", () => {
  it("Free costs 0 UZS", () => expect(initialPlans.find((p) => p.id === "free")?.price).toBe(0));
  it("Pro costs 149000 UZS per month", () =>
    expect(initialPlans.find((p) => p.id === "pro")?.price).toBe(149000));
  it("Business costs 399000 UZS per month", () =>
    expect(initialPlans.find((p) => p.id === "business")?.price).toBe(399000));
  it("uses the specified activation phone", () => expect(activationPhone).toBe("+998902610605"));
});
