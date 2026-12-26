import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PageReading } from "../src/core/types";
import { adapterFor } from "../src/providers";

export function loadFixture(path: string): Document {
  const html = readFileSync(join(__dirname, "fixtures", path), "utf8");
  return new DOMParser().parseFromString(html, "text/html");
}

export function readFixture(path: string, url: string): PageReading {
  const u = new URL(url);
  const adapter = adapterFor(u);
  if (!adapter) throw new Error(`no adapter for ${url}`);
  return adapter.read(loadFixture(path), u);
}
