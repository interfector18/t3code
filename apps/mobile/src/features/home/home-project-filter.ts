import { mSource, msg } from "gt-react-native";
import type { MessageResolver } from "../../i18n/messages";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { scopedProjectKey } from "../../lib/scopedEntities";
import type { HomeProjectScope } from "./homeThreadList";

export function toggleHomeProjectFilter(
  selectedKeys: readonly string[],
  key: string | null,
): string[] {
  if (key === null) return [];
  return selectedKeys.includes(key)
    ? selectedKeys.filter((selected) => selected !== key)
    : [...selectedKeys, key];
}

/** Resolve grouped repository scopes to environment-local projects for both mobile lists. */
export function resolveHomeProjectFilter<
  Scope extends Pick<HomeProjectScope, "key" | "title" | "projectRefs">,
>(
  scopes: ReadonlyArray<Scope>,
  selectedKeys: readonly string[],
  resolve: MessageResolver = mSource,
): {
  readonly scopes: ReadonlyArray<Scope>;
  readonly projectRefs: ReadonlyArray<ScopedProjectRef> | null;
  readonly title: string | null;
} {
  if (selectedKeys.length === 0) return { scopes: [], projectRefs: null, title: null };
  const selected = new Set(selectedKeys);
  const matchingScopes = scopes.filter((scope) => selected.has(scope.key));
  const projectRefs = new Map<string, ScopedProjectRef>();
  for (const scope of matchingScopes) {
    for (const ref of scope.projectRefs) {
      projectRefs.set(scopedProjectKey(ref.environmentId, ref.projectId), ref);
    }
  }
  return {
    scopes: matchingScopes,
    projectRefs: [...projectRefs.values()],
    title:
      matchingScopes.length === 1 ? matchingScopes[0]!.title : resolve(msg("selected projects")),
  };
}
