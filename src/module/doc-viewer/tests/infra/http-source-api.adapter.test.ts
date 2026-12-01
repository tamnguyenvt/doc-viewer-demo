import type { AddressInfo } from "node:net";
import { type ServerType, serve } from "@hono/node-server";
import { createSaleDocumentsRoutes } from "../../../mock-sales/module";
import { createServiceRecordsRoutes } from "../../../mock-service-system/module";
import {
  FailedSourceApiFault,
  InvalidSourceApiTimeoutFault,
  InvalidSourceApiUrlFault,
} from "../../app/port/out/fetching-sale-api.port";
import { HttpSaleApi } from "../../infra/http/http-sale-api.adapter";
import { HttpServiceSystemApi } from "../../infra/http/http-service-system-api.adapter";
import { InMemoryClock } from "../../infra/in-memory/in-memory-clock.adapter";

describe("Http source API adapters", () => {
  it.each([
    [
      "HttpSaleApi",
      "SALES_URL",
      (sourceApiUrl: string) =>
        new HttpSaleApi(sourceApiUrl, 30_000, new InMemoryClock(new Date())),
    ],
    [
      "HttpServiceSystemApi",
      "SERVICE_URL",
      (sourceApiUrl: string) =>
        new HttpServiceSystemApi(sourceApiUrl, 30_000, new InMemoryClock(new Date())),
    ],
  ])(
    "%s refuses an address that is no URL, naming %s",
    (_adapterName, envName, createSourceApi) => {
      expect(() => createSourceApi("not-a-url")).toThrow(InvalidSourceApiUrlFault);
      expect(() => createSourceApi("not-a-url")).toThrow(envName);
    },
  );

  it.each([
    [
      0,
      "SALES_TIMEOUT_MS",
      (requestTimeoutMs: number) =>
        new HttpSaleApi("http://x", requestTimeoutMs, new InMemoryClock(new Date())),
    ],
    [
      -1,
      "SALES_TIMEOUT_MS",
      (requestTimeoutMs: number) =>
        new HttpSaleApi("http://x", requestTimeoutMs, new InMemoryClock(new Date())),
    ],
    [
      1.5,
      "SERVICE_TIMEOUT_MS",
      (requestTimeoutMs: number) =>
        new HttpServiceSystemApi("http://x", requestTimeoutMs, new InMemoryClock(new Date())),
    ],
    [
      Number.NaN,
      "SERVICE_TIMEOUT_MS",
      (requestTimeoutMs: number) =>
        new HttpServiceSystemApi("http://x", requestTimeoutMs, new InMemoryClock(new Date())),
    ],
  ])("refuses a timeout of %s ms, naming %s", (requestTimeoutMs, envName, createSourceApi) => {
    expect(() => createSourceApi(requestTimeoutMs)).toThrow(InvalidSourceApiTimeoutFault);
    expect(() => createSourceApi(requestTimeoutMs)).toThrow(envName);
  });

  let slowMockServer: ServerType | undefined;

  afterEach(async () => {
    await new Promise((resolve) => slowMockServer?.close(resolve) ?? resolve(undefined));
    slowMockServer = undefined;
  });

  it.each([
    [
      "HttpSaleApi",
      "Sales API",
      createSaleDocumentsRoutes,
      (sourceApiUrl: string) =>
        new HttpSaleApi(sourceApiUrl, 100, new InMemoryClock(new Date())).fetchVehicleDocuments(
          "1HGCM82633A004352",
        ),
    ],
    [
      "HttpServiceSystemApi",
      "Service System API",
      createServiceRecordsRoutes,
      (sourceApiUrl: string) =>
        new HttpServiceSystemApi(
          sourceApiUrl,
          100,
          new InMemoryClock(new Date()),
        ).fetchVehicleRecords("1HGCM82633A004352"),
    ],
  ])(
    "%s drops a request its %s does not answer within its own timeout",
    async (_adapterName, sourceApiName, createMockRoutes, fetchFromSourceApi) => {
      const slowMockUrl = await new Promise<string>((resolve) => {
        slowMockServer = serve(
          { fetch: createMockRoutes({ behaviour: "slow", delayMs: 1_000 }).fetch, port: 0 },
          (addressInfo: AddressInfo) => resolve(`http://127.0.0.1:${addressInfo.port}`),
        );
      });

      const startedAt = Date.now();
      const fetchPromise = fetchFromSourceApi(slowMockUrl);

      await expect(fetchPromise).rejects.toThrow(FailedSourceApiFault);
      await expect(fetchPromise).rejects.toThrow(
        `The ${sourceApiName} did not answer within its timeout of 100 ms.`,
      );
      expect(Date.now() - startedAt).toBeLessThan(800);
    },
  );
});
