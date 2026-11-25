import {
  type ServerSetTelemetryTierInput,
  type ServerTelemetryStatus,
  TelemetryLockedError,
} from "@t3tools/contracts/server";
import type { ServerSettingsError } from "@t3tools/contracts/settings";
import { resolveTelemetryStatus } from "@t3tools/shared/otelEnvironment";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import type { TelemetryOwner } from "./Identify.ts";

export interface AnalyticsErrorReport {
  readonly runtime: "server" | "web" | "desktop";
  readonly source: string;
  readonly errorTag: string;
  readonly appFrames?: ReadonlyArray<string> | undefined;
  readonly provider?: string | undefined;
  readonly rawModel?: string | undefined;
}

// Retain the upstream service boundary, but never collect identities, buffer events, or send them.
export class AnalyticsService extends Context.Service<
  AnalyticsService,
  {
    readonly status: Effect.Effect<ServerTelemetryStatus>;
    readonly statusChanges: Stream.Stream<ServerTelemetryStatus>;
    readonly record: (
      event: string,
      properties?: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<boolean>;
    readonly recordError: (report: AnalyticsErrorReport) => Effect.Effect<boolean>;
    readonly setTier: (
      input: ServerSetTelemetryTierInput,
    ) => Effect.Effect<ServerTelemetryStatus, TelemetryLockedError | ServerSettingsError>;
    readonly flush: Effect.Effect<void>;
    readonly recordOwners: (
      owners: ReadonlyArray<TelemetryOwner>,
      observedBy: "server" | "client",
    ) => Effect.Effect<void>;
    readonly watchOwners: (
      owners: ReadonlyArray<TelemetryOwner>,
      observedBy: "server" | "client",
    ) => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/telemetry/AnalyticsService") {}

const status = resolveTelemetryStatus({ env: {} });

// Hot compatibility calls must not create replacement analytics spans.
export const layer = Layer.succeed(AnalyticsService, {
  status: Effect.succeed(status),
  statusChanges: Stream.make(status),
  record: Function.constant(Effect.succeed(false)),
  recordError: Function.constant(Effect.succeed(false)),
  setTier: Effect.fn("AnalyticsService.setTier")(function* () {
    return yield* new TelemetryLockedError({
      lockedBy: status.lockedBy ?? "environment",
      effectiveTier: status.effectiveTier,
      ...(status.lockDetail === undefined ? {} : { lockDetail: status.lockDetail }),
    });
  }),
  flush: Effect.void,
  recordOwners: Function.constant(Effect.void),
  watchOwners: Function.constant(Effect.void),
});
