import type { PageReading, ProviderId } from "../core/types";

export interface ProviderAdapter {
  id: ProviderId;
  name: string;
  matches(url: URL): boolean;
  read(doc: Document, url: URL): PageReading;
}
