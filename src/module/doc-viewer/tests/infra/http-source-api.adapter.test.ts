import { InvalidSourceApiUrlFault } from "../../app/port/out/fetching-sale-api.port";
import { HttpSaleApi } from "../../infra/http/http-sale-api.adapter";
import { HttpServiceSystemApi } from "../../infra/http/http-service-system-api.adapter";

describe("Http source API adapters", () => {
  it.each([
    ["HttpSaleApi", "SALES_URL", (sourceApiUrl: string) => new HttpSaleApi(sourceApiUrl)],
    [
      "HttpServiceSystemApi",
      "SERVICE_URL",
      (sourceApiUrl: string) => new HttpServiceSystemApi(sourceApiUrl),
    ],
  ])(
    "%s refuses an address that is no URL, naming %s",
    (_adapterName, envName, createSourceApi) => {
      expect(() => createSourceApi("not-a-url")).toThrow(InvalidSourceApiUrlFault);
      expect(() => createSourceApi("not-a-url")).toThrow(envName);
    },
  );
});
