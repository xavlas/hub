// Which applications belong to a platform, from the anchors and their containment.
import type { ElementView } from "@kanopai/server/contract";
import { expect, it } from "vitest";
import { platformsOf } from "../../src/tower/context.tsx";

const app = (slug: string) => ({ natural_key: `application:${slug}`, label: slug }) as ElementView;
const contains = (a: string, b: string) =>
  ({ source: { natural_key: `application:${a}` }, target: { natural_key: `application:${b}` } }) as ElementView;

it("gives each platform its applications at any depth, a loop included", () => {
  const all = ["shop", "bank", "web", "api", "core"].map(app);
  const links = [contains("shop", "web"), contains("web", "api"), contains("api", "web"), contains("bank", "core")];
  expect(platformsOf(all, links).map((p) => [p.slug, p.applications])).toEqual([
    ["shop", ["shop", "web", "api"]],
    ["bank", ["bank", "core"]],
  ]);
});
