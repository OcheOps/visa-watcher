import type { PageReading, ProviderId } from "./core/types";

export interface ReadingMessage {
  type: "PAGE_READING";
  provider: ProviderId;
  host: string;
  url: string;
  reading: PageReading;
}
