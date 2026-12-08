import { describe, expect, test } from "vitest";
import { isSafeCssValue } from "./richDom";

describe("isSafeCssValue", () => {
  test("accepts valid colours and font stacks", () => {
    expect(isSafeCssValue("#ff00aa")).toBe(true);
    expect(isSafeCssValue("rgb(10, 20, 30)")).toBe(true);
    expect(isSafeCssValue('"Funnel Sans Variable", sans-serif')).toBe(true);
    expect(isSafeCssValue("serif")).toBe(true);
  });

  test("rejects CSS injection and remote URL payloads", () => {
    expect(isSafeCssValue("red; background-image: url(https://evil.test/x)")).toBe(false);
    expect(isSafeCssValue("url(https://evil.test/x)")).toBe(false);
    expect(isSafeCssValue("serif; color: blue")).toBe(false);
    expect(isSafeCssValue("red } body { display: none")).toBe(false);
    expect(isSafeCssValue("")).toBe(false);
  });
});
