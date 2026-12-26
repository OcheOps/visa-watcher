import { generic } from "./generic";
import { tlscontact } from "./tlscontact";
import type { ProviderAdapter } from "./types";
import { vfs } from "./vfs";

export const PROVIDERS: readonly ProviderAdapter[] = [vfs, tlscontact, generic];

export function adapterFor(url: URL): ProviderAdapter | undefined {
  return PROVIDERS.find(p => p.matches(url));
}

export type { ProviderAdapter };
