import { readdirSync, readFileSync } from "node:fs";
import { parse } from "postcss";
import { expect, test } from "vitest";

test("hover and press only change appearance, including in narrow containers", () => {
  const styles = ["src", "design"].flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".css"))
      .map((name) => dir + "/" + name),
  );
  expect(styles).toContain("src/base.css");
  const issues: string[] = [];
  for (const file of styles) {
    parse(readFileSync(file, "utf8")).walkRules((rule) => {
      // Even ".plain, .plain:hover" can override a screen's sizing on hover.
      for (const selector of rule.selectors)
        if (selector.includes(":hover"))
          expect(selector, file).toContain("[data-mouse]");
      if (!/:hover|:active|\[data-pressed\]/.test(rule.selector)) return;
      rule.walkDecls((decl) => {
        if (
          /^(background|color|opacity|transform|translate|scale|rotate|filter|outline|text-decoration|text-underline|text-shadow|box-shadow|cursor|fill|stroke|transition)(-|$)/.test(
            decl.prop,
          ) ||
          /^border(-[a-z]+)*-(color|radius)$/.test(decl.prop)
        )
          return;
        issues.push(`${file}:${decl.source?.start?.line} ${decl.prop}`);
      });
    });
  }
  expect(issues).toEqual([]);
});
