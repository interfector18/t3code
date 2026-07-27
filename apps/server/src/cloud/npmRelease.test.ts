import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ServerNpmReleaseError } from "@t3tools/contracts/server";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Result from "effect/Result";
import * as TestClock from "effect/testing/TestClock";

import * as NpmRelease from "./npmRelease.ts";

const FORK_INDEX = "https://api.github.com/repos/interfector18/t3code/releases";
const FORK_DOWNLOADS = "https://github.com/interfector18/t3code/releases/download";
const nightly = "0.1.16-nightly.20261215.106";

const makeService = Effect.fnUntraced(function* (respond: (url: string) => Response) {
  const urls: string[] = [];
  const service = yield* NpmRelease.make().pipe(
    Effect.provideService(
      HttpClient.HttpClient,
      HttpClient.make((request) => {
        urls.push(request.url);
        return Effect.succeed(HttpClientResponse.fromWeb(request, respond(request.url)));
      }),
    ),
    Effect.provideService(HostProcess.Environment, {}),
  );
  return { service, urls };
}, Effect.provide(NodeServices.layer));

it.effect("offers the newest release servers can download, not upstream's npm build", () =>
  Effect.gen(function* () {
    const { service, urls } = yield* makeService(() =>
      Response.json([{ tag_name: `v${nightly}` }, { tag_name: "v0.1.16-nightly.20261214.105" }]),
    );
    expect(yield* service.get({ spec: "nightly" })).toEqual({ version: nightly });
    expect(yield* service.get({ spec: "nightly" })).toEqual({ version: nightly });
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain(FORK_INDEX);
    yield* TestClock.adjust("1 minute");
    yield* service.get({ spec: "nightly" });
    expect(urls).toHaveLength(2);
  }),
);

it.effect("checks an exact version against the release downloads", () =>
  Effect.gen(function* () {
    const { service, urls } = yield* makeService(
      (url) => new Response(null, { status: url.includes(nightly) ? 200 : 404 }),
    );
    expect(yield* service.get({ spec: nightly })).toEqual({ version: nightly });
    expect(yield* service.get({ spec: "0.1.17-nightly.20261217.6360" })).toBeNull();
    expect(urls).toEqual([
      `${FORK_DOWNLOADS}/v${nightly}/SHA256SUMS`,
      `${FORK_DOWNLOADS}/v0.1.17-nightly.20261217.6360/SHA256SUMS`,
    ]);
  }),
);

it.effect("retries a failed lookup instead of caching the failure", () =>
  Effect.gen(function* () {
    let calls = 0;
    const { service } = yield* makeService(() => {
      calls += 1;
      return calls === 1
        ? new Response("{}", { status: 503 })
        : Response.json([{ tag_name: `v${nightly}` }]);
    });
    expect(Result.isFailure(yield* service.get({ spec: "nightly" }).pipe(Effect.result))).toBe(
      true,
    );
    expect(yield* service.get({ spec: "nightly" })).toEqual({ version: nightly });
  }),
);

it.effect.each(["nightly", nightly])("reports an unreachable index for %s", (spec) =>
  Effect.gen(function* () {
    const { service } = yield* makeService(() => new Response("{}", { status: 503 }));
    const found = yield* service.get({ spec }).pipe(Effect.result);
    expect(Result.isFailure(found) && found.failure).toBeInstanceOf(ServerNpmReleaseError);
  }),
);

it.effect("rejects invalid release specs before any request", () =>
  Effect.gen(function* () {
    const { service, urls } = yield* makeService(() => new Response(null, { status: 500 }));
    const found = yield* service
      .get({ spec: "--registry=https://example.com" })
      .pipe(Effect.result);
    expect(Result.isFailure(found)).toBe(true);
    expect(urls).toEqual([]);
  }),
);
