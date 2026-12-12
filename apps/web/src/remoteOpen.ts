import {
  connectionRoutes,
  type ConnectionRoute,
  type ConnectionTarget,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopDiscoveredSshHost } from "@t3tools/contracts/ipc";
import {
  REMOTE_CAPABLE_EDITOR_IDS,
  type EditorId,
  type RemoteOpenTarget,
} from "@t3tools/contracts/editor";
import {
  isLocalLoopbackHost,
  isPrivateNetworkHost,
  isSharedAddressSpaceHost,
} from "@t3tools/shared/hostClassification";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { useAtomValue } from "@effect/atom-react";

import { browserClientOs, type BrowserIdentity } from "~/connection/clientMetadata";
import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import { isLoopbackHostname } from "~/environments/primary/target";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useClientSettings } from "~/hooks/useSettings";
import { desktopSshHostsStateAtom } from "~/state/desktopSshHosts";
import { environmentPresentations } from "~/state/presentation";
import { hostEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentSession } from "~/state/session";

export interface RemoteOpenHost {
  readonly kind: "ssh-alias" | "connection" | RemoteOpenTarget["kind"];
  readonly host: string;
  readonly username?: string;
}

export type RemoteOpenState =
  | { readonly mode: "local-exec" }
  | { readonly mode: "remote-links"; readonly host: RemoteOpenHost }
  | { readonly mode: "remote-unavailable" };

export type RemoteOpenMode = RemoteOpenState["mode"];

export interface RemoteOpenResolution {
  readonly state: RemoteOpenState;
  readonly isResolved: boolean;
}

const LOCAL_EXEC: RemoteOpenState = { mode: "local-exec" };
const REMOTE_UNAVAILABLE: RemoteOpenState = { mode: "remote-unavailable" };
const UNRESOLVED_REMOTE_OPEN: RemoteOpenResolution = {
  state: LOCAL_EXEC,
  isResolved: false,
};

function parseHostname(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function firstSshTarget(routes: ReadonlyArray<ConnectionRoute>) {
  for (const route of routes) {
    const profile = Option.getOrNull(route.profile);
    if (profile?._tag === "SshConnectionProfile" && profile.target.alias.length > 0) {
      return profile.target;
    }
  }
  return null;
}

export function resolveRemoteOpenState(input: {
  readonly target: ConnectionTarget | null;
  /** The environment's saved routes, preferred route first. */
  readonly routes: ReadonlyArray<ConnectionRoute>;
  readonly remoteOpenTargets: ReadonlyArray<RemoteOpenTarget> | undefined;
  readonly isDesktopRenderer: boolean;
  readonly hostEnvironmentId: string | null;
  /** Where this client currently reaches the server over HTTP, if directly. */
  readonly connectionHttpBaseUrl?: string | null;
  /** This device's ssh config hosts; desktop only. */
  readonly sshConfigHosts?: ReadonlyArray<DesktopDiscoveredSshHost>;
}): RemoteOpenState {
  const { target } = input;
  if (target === null || target.environmentId === input.hostEnvironmentId) {
    return LOCAL_EXEC;
  }
  if (target._tag === "PrimaryConnectionTarget") {
    // Desktop owns its primary even at a non-loopback WSL2 NAT address.
    if (input.isDesktopRenderer) {
      return LOCAL_EXEC;
    }
    const hostname = parseHostname(target.httpBaseUrl);
    if (hostname !== null && isLoopbackHostname(hostname)) {
      return LOCAL_EXEC;
    }
  } else if (isDesktopLocalConnectionTarget(target)) {
    return LOCAL_EXEC;
  }

  const sshTarget = firstSshTarget(input.routes);
  if (sshTarget !== null) {
    const { alias } = sshTarget;
    const userSeparator = alias.lastIndexOf("@");
    const host = userSeparator === -1 ? alias : alias.slice(userSeparator + 1);
    const username =
      sshTarget.username?.trim() || (userSeparator === -1 ? null : alias.slice(0, userSeparator));
    return {
      mode: "remote-links",
      host: {
        kind: "ssh-alias",
        host,
        ...(username === null ? {} : { username }),
      },
    };
  }
  const connectionHost = sshReachableHostname(input.connectionHttpBaseUrl ?? null);
  const advertisedHosts = (input.remoteOpenTargets ?? []).flatMap((advertised) =>
    advertised.kind === "mdns"
      ? [advertised.host, advertised.host.replace(/\.local$/iu, "")]
      : [advertised.host],
  );
  const configAlias = matchSshConfigAlias(input.sshConfigHosts ?? [], [
    ...(connectionHost === null ? [] : [connectionHost]),
    ...advertisedHosts,
  ]);
  if (configAlias !== null) {
    return { mode: "remote-links", host: { kind: "ssh-alias", host: configAlias } };
  }
  const advertised = input.remoteOpenTargets?.[0];
  // The address this client already reaches the server at; an advertised Tailscale or
  // mDNS name may not resolve from here.
  if (connectionHost !== null) {
    return {
      mode: "remote-links",
      host: {
        kind: "connection",
        host: connectionHost,
        ...(advertised?.username === undefined ? {} : { username: advertised.username }),
      },
    };
  }
  if (advertised !== undefined) {
    return { mode: "remote-links", host: advertised };
  }
  return REMOTE_UNAVAILABLE;
}

function sshReachableHostname(httpBaseUrl: string | null): string | null {
  if (httpBaseUrl === null) return null;
  const hostname = parseHostname(httpBaseUrl);
  // IPv6 literals and loopback forwards (SSH tunnels, proxies) are not SSH destinations.
  if (hostname === null || hostname.includes(":") || hostname.startsWith("[")) return null;
  if (isLocalLoopbackHost(hostname)) return null;
  return isPrivateNetworkHost(hostname) || isSharedAddressSpaceHost(hostname) ? hostname : null;
}

/** The first ssh config alias whose name or HostName is one of `names`, tried in order. */
export function matchSshConfigAlias(
  hosts: ReadonlyArray<DesktopDiscoveredSshHost>,
  names: ReadonlyArray<string>,
): string | null {
  const configured = hosts.filter((host) => host.source === "ssh-config");
  for (const name of names) {
    const wanted = name.toLowerCase();
    const match = configured.find(
      (host) => host.hostname.toLowerCase() === wanted || host.alias.toLowerCase() === wanted,
    );
    if (match !== undefined) return match.alias;
  }
  return null;
}

/** A manual host entry, `host` or `user@host`. */
export function parseRemoteOpenOverride(value: string): RemoteOpenHost | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const userSeparator = trimmed.lastIndexOf("@");
  const host = userSeparator === -1 ? trimmed : trimmed.slice(userSeparator + 1);
  const username = userSeparator === -1 ? "" : trimmed.slice(0, userSeparator);
  if (host.length === 0) return null;
  return { kind: "ssh-alias", host, ...(username.length === 0 ? {} : { username }) };
}

function remoteOpenStatesEqual(previous: RemoteOpenState, next: RemoteOpenState): boolean {
  if (previous.mode !== next.mode) return false;
  if (previous.mode !== "remote-links" || next.mode !== "remote-links") return true;
  return (
    previous.host.kind === next.host.kind &&
    previous.host.host === next.host.host &&
    previous.host.username === next.host.username
  );
}

// Config pushes recreate presentations; preserve equal resolutions to avoid re-rendering file links.
const remoteOpenResolutionAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): RemoteOpenResolution => {
    const presentation = get(environmentPresentations.presentationAtom(environmentId));
    const entry = presentation?.entry ?? null;
    if (entry === null) {
      return UNRESOLVED_REMOTE_OPEN;
    }
    const prepared = Option.getOrNull(
      get(environmentSession.preparedConnectionValueAtom(environmentId)),
    );
    const directTarget =
      prepared !== null &&
      (prepared.target._tag === "PrimaryConnectionTarget" ||
        prepared.target._tag === "BearerConnectionTarget");
    const isDesktopRenderer = window.desktopBridge !== undefined;
    const next: RemoteOpenResolution = {
      state: resolveRemoteOpenState({
        target: entry.target,
        routes: connectionRoutes(entry),
        remoteOpenTargets: presentation?.serverConfig?.remoteOpenTargets,
        isDesktopRenderer,
        hostEnvironmentId: get(hostEnvironmentIdAtom),
        connectionHttpBaseUrl: directTarget ? prepared.httpBaseUrl : null,
        sshConfigHosts: isDesktopRenderer
          ? AsyncResult.getOrElse(get(desktopSshHostsStateAtom), () => [])
          : [],
      }),
      isResolved: true,
    };
    const previous = Option.getOrNull(get.self<RemoteOpenResolution>());
    return previous !== null &&
      previous.isResolved &&
      remoteOpenStatesEqual(previous.state, next.state)
      ? previous
      : next;
  }).pipe(Atom.withLabel(`remote-open-resolution:${environmentId}`)),
);

const UNRESOLVED_REMOTE_OPEN_ATOM = Atom.make(UNRESOLVED_REMOTE_OPEN);

/** The host chosen without this device's manual override. */
export function useAutomaticRemoteOpenResolution(
  environmentId: EnvironmentId | null,
): RemoteOpenResolution {
  return useAtomValue(
    environmentId === null ? UNRESOLVED_REMOTE_OPEN_ATOM : remoteOpenResolutionAtom(environmentId),
  );
}

export function useRemoteOpenResolution(environmentId: EnvironmentId | null): RemoteOpenResolution {
  const automatic = useAutomaticRemoteOpenResolution(environmentId);
  const override = useClientSettings((settings) =>
    environmentId === null ? undefined : settings.editorSshHosts[environmentId],
  );
  const host = override === undefined ? null : parseRemoteOpenOverride(override);
  if (host === null || !automatic.isResolved || automatic.state.mode === "local-exec") {
    return automatic;
  }
  return { isResolved: true, state: { mode: "remote-links", host } };
}

export function useRemoteOpenState(environmentId: EnvironmentId | null): RemoteOpenState {
  return useRemoteOpenResolution(environmentId).state;
}

const REMOTE_FALLBACK_EDITORS: ReadonlyArray<EditorId> = ["vscode"];

// Phone and tablet browsers have no desktop editor to receive a vscode:// remote link.
export function remoteFallbackEditors(identity: BrowserIdentity): ReadonlyArray<EditorId> {
  const os = browserClientOs(identity);
  return os === "iOS" || os === "Android" ? [] : REMOTE_FALLBACK_EDITORS;
}

// Probed once per page: installed editors rarely change, and the probe spawns processes.
const remoteCapableEditorsAtom = Atom.make((get): ReadonlyArray<EditorId> => {
  const probe = window.desktopBridge?.probeRemoteEditors;
  probe?.().then(
    (ids) => {
      const remoteCapable = ids.filter((id) => REMOTE_CAPABLE_EDITOR_IDS.includes(id));
      if (remoteCapable.length > 0) get.setSelf(remoteCapable);
    },
    () => undefined,
  );
  return remoteFallbackEditors(navigator);
}).pipe(Atom.keepAlive, Atom.withLabel("remote-capable-editors"));

export function useRemoteCapableEditors(): ReadonlyArray<EditorId> {
  return useAtomValue(remoteCapableEditorsAtom);
}

/** Resolves false when the desktop refuses the URL, including unsupported editor schemes. */
export async function openRemoteEditorUrl(url: string): Promise<boolean> {
  const bridge = window.desktopBridge;
  if (bridge !== undefined) {
    try {
      return await bridge.openExternal(url);
    } catch {
      return false;
    }
  }
  window.location.assign(url);
  return true;
}

const REMOTE_OPEN_HINT_KEY = "t3code:remote-open-hint-seen";

export function useRemoteOpenHint(): readonly [seen: boolean, markSeen: () => void] {
  const [seen, setSeen] = useLocalStorage(REMOTE_OPEN_HINT_KEY, false, Schema.Boolean);
  return [seen, () => setSeen(true)] as const;
}
