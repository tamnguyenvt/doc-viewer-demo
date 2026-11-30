import { serve } from "@hono/node-server";
import {
  createSaleDocumentsRoutes,
  MOCK_BEHAVIOURS,
  type MockBehaviour,
} from "./presentation/http/sale-documents.routes";

const mockBehaviourName = process.env.SALES_BEHAVIOUR ?? "answer";
const mockBehaviourKind = mockBehaviourName as MockBehaviour["behaviour"];
if (!MOCK_BEHAVIOURS.includes(mockBehaviourKind)) {
  throw new Error(
    `SALES_BEHAVIOUR is set to "${mockBehaviourName}"; set it to one of ${MOCK_BEHAVIOURS.join(", ")}.`,
  );
}

const mockDelayMsText = process.env.SALES_DELAY_MS;
if (mockDelayMsText !== undefined && !/^\d+$/.test(mockDelayMsText)) {
  throw new Error(
    `SALES_DELAY_MS is set to "${mockDelayMsText}"; set it to a whole number of milliseconds.`,
  );
}
if (mockDelayMsText !== undefined && mockBehaviourKind !== "slow") {
  throw new Error(
    `SALES_DELAY_MS is set while SALES_BEHAVIOUR is "${mockBehaviourKind}"; it is read only with "slow".`,
  );
}

serve(
  {
    fetch: createSaleDocumentsRoutes({
      behaviour: mockBehaviourKind,
      delayMs: mockDelayMsText === undefined ? undefined : Number(mockDelayMsText),
    }).fetch,
    port: Number(process.env.PORT ?? 3001),
  },
  (addressInfo) =>
    console.info(
      `Mock Sales System listening on port ${addressInfo.port}, behaviour ${mockBehaviourName}`,
    ),
);
