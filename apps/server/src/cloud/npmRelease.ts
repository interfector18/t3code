import {
  ServerNpmReleaseError,
  ServerNpmReleaseInput,
  type ServerNpmRelease,
} from "@t3tools/contracts/server";
import { CLI_RELEASE_CHECKSUMS_FILE, cliReleaseAssetUrl } from "@t3tools/shared/cliRelease";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";

import { resolveNewestVersion } from "../cli/update.ts";

const decodeInput = Schema.decodeUnknownEffect(ServerNpmReleaseInput);

export class NpmRelease extends Context.Service<
  NpmRelease,
  {
    readonly get: (
      input: ServerNpmReleaseInput,
    ) => Effect.Effect<ServerNpmRelease | null, ServerNpmReleaseError>;
  }
>()("t3/cloud/npmRelease") {}

/**
 * npm's `t3` package holds only upstream builds. Read the release index servers download from,
 * so clients never ask a server for a version this fork has not published.
 */
export const make = Effect.fn("NpmRelease.make")(function* () {
  const http = yield* HttpClient.HttpClient;
  const lookupExact = Effect.fn("NpmRelease.lookupExact")(function* (version: string) {
    const unreachable = new ServerNpmReleaseError({
      reason: "The release index could not be reached.",
    });
    const response = yield* http.head(cliReleaseAssetUrl(version, CLI_RELEASE_CHECKSUMS_FILE)).pipe(
      Effect.timeout(Duration.seconds(15)),
      Effect.mapError(() => unreachable),
    );
    if (response.status === 404) return null;
    if (response.status < 200 || response.status >= 300) return yield* unreachable;
    return { version };
  });
  const cache = yield* Cache.makeWith(
    Effect.fn("NpmRelease.lookup")(function* (spec: string) {
      if (spec !== "latest" && spec !== "nightly") return yield* lookupExact(spec);
      const version = yield* resolveNewestVersion(spec === "latest" ? "stable" : "nightly").pipe(
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.mapError((error) => new ServerNpmReleaseError({ reason: error.message })),
      );
      return { version };
    }),
    {
      capacity: 32,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.minutes(1) : Duration.zero),
    },
  );
  return NpmRelease.of({
    get: Effect.fn("NpmRelease.get")(function* (input) {
      const { spec } = yield* decodeInput(input).pipe(
        Effect.mapError(
          // oxlint-disable-next-line t3code/require-error-cause -- RPC wire error with no cause field; the reason already names the invalid input
          () => new ServerNpmReleaseError({ reason: "Invalid release version or track." }),
        ),
      );
      return yield* Cache.get(cache, spec);
    }),
  });
});

export const layer = Layer.effect(NpmRelease, make());
