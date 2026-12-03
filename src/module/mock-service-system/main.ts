import { serve } from "@hono/node-server";
import {
  createServiceRecordsRoutes,
  MOCK_BEHAVIOURS,
  type MockBehaviour,
} from "./presentation/http/service-records.routes";

const mockBehaviourName = process.env.SERVICE_BEHAVIOUR ?? "answer";
const mockBehaviourKind = mockBehaviourName as MockBehaviour["behaviour"];
if (!MOCK_BEHAVIOURS.includes(mockBehaviourKind)) {
  throw new Error(
    `SERVICE_BEHAVIOUR is set to "${mockBehaviourName}"; set it to one of ${MOCK_BEHAVIOURS.join(", ")}.`,
  );
}

const mockDelayMsText = process.env.SERVICE_DELAY_MS;
if (mockDelayMsText !== undefined && !/^\d+$/.test(mockDelayMsText)) {
  throw new Error(
    `SERVICE_DELAY_MS is set to "${mockDelayMsText}"; set it to a whole number of milliseconds.`,
  );
}
if (mockDelayMsText !== undefined && mockBehaviourKind !== "slow") {
  throw new Error(
    `SERVICE_DELAY_MS is set while SERVICE_BEHAVIOUR is "${mockBehaviourKind}"; it is read only with "slow".`,
  );
}

serve(
  {
    fetch: createServiceRecordsRoutes({
      behaviour: mockBehaviourKind,
      delayMs: mockDelayMsText === undefined ? undefined : Number(mockDelayMsText),
    }).fetch,
    port: Number(process.env.PORT ?? 3002),
  },
  (addressInfo) =>
    console.info(
      `Mock Service System listening on port ${addressInfo.port}, behaviour ${mockBehaviourName}`,
    ),
);
