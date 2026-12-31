// The sequence of a journey, computed from rows shaped as view:remote_sequence and view:code_sequence return them:
// Train Ticket's booking (the 25 messages of the mockup's data pack) and a cut of OFBiz's processorder with the cases
// the screen must get right: calls declared outside their method (service ECAs), nesting, the three levels, « × n »,
// the shared component counted the same at both levels of a monolith, the cap, and the chain of a chosen message.
import type { ViewCell, ViewElementRef } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { type BandSpan, placeGroupLabels, splitName } from "../../src/tower/views/sequence/header.ts";
import { geometry, pillBoxes } from "../../src/tower/views/sequence/SequenceDrawing.tsx";
import {
  CLASS_CAP,
  captionOf,
  chainOf,
  declaredOutside,
  entryText,
  type Hop,
  hopTree,
  lastSegment,
  methodOf,
  orderKey,
  rankEntries,
  readEntries,
  readSequenceRows,
  type SequenceContext,
  type SequenceEntry,
  type SequenceRow,
  sequenceOf,
  walk,
} from "../../src/tower/views/sequence/sequence.ts";

const ref = (natural_key: string, type: string): ViewElementRef => ({
  id: natural_key,
  kind: "node",
  graph_id: type === "entry_point" ? "web_ui/x" : "technical/x",
  type,
  natural_key,
  label: natural_key,
  status: null,
  source_id: null,
  target_id: null,
});
const method = (file: string, cls: string, name: string) => ref(`method:${file}#pkg::${cls}::${name}`, "method");
const entry = (call: string) => {
  const [verb, path] = call.split(" ");
  return ref(`entry_point:${verb}:${path}`, "entry_point");
};

const COLUMNS = [
  "order_key",
  "depth",
  "caller",
  "callee",
  "link",
  "caller_part",
  "callee_part",
  "caller_file",
  "callee_file",
  "callee_handler",
  "line",
  "sites",
  "services",
  "level",
];
const result = (rows: ViewCell[][]) => ({ columns: COLUMNS, rows });

// order_key, depth, from, to, caller class, caller method, call, file, line, level, callee handler (data pack)
type TtRaw = [number[], number, string, string, string | null, string | null, string, string, number, string, string];
const TT: TtRaw[] = [
  [
    [],
    0,
    "ts-gateway-service",
    "ts-preserve-service",
    null,
    null,
    "POST /api/v1/preserveservice/preserve",
    "ts-gateway-service/src/main/resources/application.yml",
    131,
    "a",
    "PreserveController.preserve",
  ],
  [
    [36, 12, 52, 350],
    1,
    "ts-preserve-service",
    "ts-security-service",
    "PreserveServiceImpl",
    "checkSecurity",
    "GET /api/v1/securityservice/securityConfigs/{accountId}",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    350,
    "a",
    "SecurityController.check",
  ],
  [
    [36, 12, 52, 350, 63, 20, 111, 133],
    2,
    "ts-security-service",
    "ts-order-service",
    "SecurityServiceImpl",
    "getSecurityOrderInfoFromOrder",
    "GET /api/v1/orderservice/order/security/{checkDate}/{accountId}",
    "ts-security-service/src/main/java/security/service/SecurityServiceImpl.java",
    133,
    "a",
    "OrderController.securityInfoCheck",
  ],
  [
    [36, 12, 52, 350, 63, 20, 112, 148],
    2,
    "ts-security-service",
    "ts-order-other-service",
    "SecurityServiceImpl",
    "getSecurityOrderOtherInfoFromOrder",
    "GET /api/v1/orderOtherService/orderOther/security/{checkDate}/{accountId}",
    "ts-security-service/src/main/java/security/service/SecurityServiceImpl.java",
    148,
    "a",
    "OrderOtherController.securityInfoCheck",
  ],
  [
    [36, 12, 62, 381],
    1,
    "ts-preserve-service",
    "ts-contacts-service",
    "PreserveServiceImpl",
    "getContactsById",
    "GET /api/v1/contactservice/contacts/{id}",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    381,
    "h",
    "ContactsController.getContactsByContactsId",
  ],
  [
    [36, 12, 78, 365],
    1,
    "ts-preserve-service",
    "ts-travel-service",
    "PreserveServiceImpl",
    "getTripAllDetailInformation",
    "POST /api/v1/travelservice/trip_detail",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    365,
    "a",
    "TravelController.getTripAllDetailInfo",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 396],
    2,
    "ts-travel-service",
    "ts-basic-service",
    "TravelServiceImpl",
    "getTickets",
    "POST /api/v1/basicservice/basic/travel",
    "ts-travel-service/src/main/java/travel/service/TravelServiceImpl.java",
    396,
    "a",
    "BasicController.queryForTravel",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 396, 39, 23, 49, 362],
    3,
    "ts-basic-service",
    "ts-station-service",
    "BasicServiceImpl",
    "checkStationExists",
    "GET /api/v1/stationservice/stations/id/{stationNameForId}",
    "ts-basic-service/src/main/java/fdse/microservice/service/BasicServiceImpl.java",
    362,
    "a",
    "StationController.queryForStationId",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 396, 39, 23, 61, 393],
    3,
    "ts-basic-service",
    "ts-train-service",
    "BasicServiceImpl",
    "queryTrainTypeByName",
    "GET /api/v1/trainservice/trains/byName/{name}",
    "ts-basic-service/src/main/java/fdse/microservice/service/BasicServiceImpl.java",
    393,
    "a",
    "TrainController.retrieveByName",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 396, 39, 23, 73, 427],
    3,
    "ts-basic-service",
    "ts-route-service",
    "BasicServiceImpl",
    "getRouteByRouteId",
    "GET /api/v1/routeservice/routes/{routeId}",
    "ts-basic-service/src/main/java/fdse/microservice/service/BasicServiceImpl.java",
    427,
    "a",
    "RouteController.queryById",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 396, 39, 23, 98, 446],
    3,
    "ts-basic-service",
    "ts-price-service",
    "BasicServiceImpl",
    "queryPriceConfigByRouteIdAndTrainType",
    "GET /api/v1/priceservice/prices/{routeId}/{trainType}",
    "ts-basic-service/src/main/java/fdse/microservice/service/BasicServiceImpl.java",
    446,
    "a",
    "PriceController.query",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 411, 426, 552],
    2,
    "ts-travel-service",
    "ts-seat-service",
    "TravelServiceImpl",
    "getRestTicketNumber",
    "POST /api/v1/seatservice/seats/left_tickets",
    "ts-travel-service/src/main/java/travel/service/TravelServiceImpl.java",
    552,
    "a",
    "SeatController.getLeftTicketOfInterval",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 411, 426, 552, 58, 13, 144],
    3,
    "ts-seat-service",
    "ts-order-service",
    "SeatServiceImpl",
    "getLeftTicketOfInterval",
    "POST /api/v1/orderservice/order/tickets",
    "ts-seat-service/src/main/java/seat/service/SeatServiceImpl.java",
    144,
    "a",
    "OrderController.getTicketListByDateAndTripId",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 411, 426, 552, 58, 13, 160],
    3,
    "ts-seat-service",
    "ts-order-other-service",
    "SeatServiceImpl",
    "getLeftTicketOfInterval",
    "POST /api/v1/orderOtherService/orderOther/tickets",
    "ts-seat-service/src/main/java/seat/service/SeatServiceImpl.java",
    160,
    "a",
    "OrderOtherController.getTicketListByDateAndTripId",
  ],
  [
    [36, 12, 78, 365, 160, 32, 308, 411, 426, 552, 58, 13, 190, 210],
    3,
    "ts-seat-service",
    "ts-config-service",
    "SeatServiceImpl",
    "getDirectProportion",
    "GET /api/v1/configservice/configs/{configName}",
    "ts-seat-service/src/main/java/seat/service/SeatServiceImpl.java",
    210,
    "a",
    "ConfigController.retrieve",
  ],
  [
    [36, 12, 129],
    1,
    "ts-preserve-service",
    "ts-basic-service",
    "PreserveServiceImpl",
    "preserve",
    "POST /api/v1/basicservice/basic/travel",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    129,
    "a",
    "BasicController.queryForTravel",
  ],
  [
    [36, 12, 151, 278],
    1,
    "ts-preserve-service",
    "ts-seat-service",
    "PreserveServiceImpl",
    "dipatchSeat",
    "POST /api/v1/seatservice/seats",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    278,
    "a",
    "SeatController.create",
  ],
  [
    [36, 12, 151, 278, 42, 12, 60],
    2,
    "ts-seat-service",
    "ts-order-service",
    "SeatServiceImpl",
    "distributeSeat",
    "POST /api/v1/orderservice/order/tickets",
    "ts-seat-service/src/main/java/seat/service/SeatServiceImpl.java",
    60,
    "a",
    "OrderController.getTicketListByDateAndTripId",
  ],
  [
    [36, 12, 151, 278, 42, 12, 73],
    2,
    "ts-seat-service",
    "ts-order-other-service",
    "SeatServiceImpl",
    "distributeSeat",
    "POST /api/v1/orderOtherService/orderOther/tickets",
    "ts-seat-service/src/main/java/seat/service/SeatServiceImpl.java",
    73,
    "a",
    "OrderOtherController.getTicketListByDateAndTripId",
  ],
  [
    [36, 12, 170, 396],
    1,
    "ts-preserve-service",
    "ts-order-service",
    "PreserveServiceImpl",
    "createOrder",
    "POST /api/v1/orderservice/order",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    396,
    "a",
    "OrderController.createNewOrder",
  ],
  [
    [36, 12, 182, 320],
    1,
    "ts-preserve-service",
    "ts-assurance-service",
    "PreserveServiceImpl",
    "addAssuranceForOrder",
    "GET /api/v1/assuranceservice/assurances/{typeIndex}/{orderId}",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    320,
    "h",
    "AssuranceController.createNewAssurance",
  ],
  [
    [36, 12, 206, 411],
    1,
    "ts-preserve-service",
    "ts-food-service",
    "PreserveServiceImpl",
    "createFoodOrder",
    "POST /api/v1/foodservice/orders",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    411,
    "a",
    "FoodController.createFoodOrder",
  ],
  [
    [36, 12, 232, 425],
    1,
    "ts-preserve-service",
    "ts-consign-service",
    "PreserveServiceImpl",
    "createConsign",
    "POST /api/v1/consignservice/consigns",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    425,
    "a",
    "ConsignController.insertConsign",
  ],
  [
    [36, 12, 232, 425, 37, 22, 67],
    2,
    "ts-consign-service",
    "ts-consign-price-service",
    "ConsignServiceImpl",
    "insertConsignRecord",
    "GET /api/v1/consignpriceservice/consignprice/{weight}/{isWithinRegion}",
    "ts-consign-service/src/main/java/consign/service/ConsignServiceImpl.java",
    67,
    "a",
    "ConsignPriceController.getPriceByWeightAndRegion",
  ],
  [
    [36, 12, 245, 306],
    1,
    "ts-preserve-service",
    "ts-user-service",
    "PreserveServiceImpl",
    "getAccount",
    "GET /api/v1/userservice/users/id/{userId}",
    "ts-preserve-service/src/main/java/preserve/service/PreserveServiceImpl.java",
    306,
    "a",
    "UserController.getUserByUserId",
  ],
];

/** The TT pack as view:remote_sequence rows; the server answers them sorted by order_key, here they come shuffled. */
function ttRows(): ViewCell[][] {
  const rows = TT.map(([key, depth, from, to, cls, name, call, file, line, level, handler]) => {
    const [hcls, hmethod] = handler.split(".");
    const caller = cls === null ? entry("ANY /api/v1/preserveservice/**") : method(file, cls, name ?? "");
    return [
      key,
      depth,
      caller,
      entry(call),
      depth === 0 ? "routes_to" : "calls_remote",
      from,
      to,
      file,
      `${to}/src/main/java/${hcls}.java`,
      `pkg.${hcls}::${hmethod}`,
      line,
      [`${file}:${line}`],
      null,
      level === "h" ? "hypothesis" : "asserted",
    ] as ViewCell[];
  });
  return [...rows.slice(12), ...rows.slice(0, 12)];
}

const PARTS: SequenceContext = { components: null, shared: null };

describe("Train Ticket's booking, platform of applications", () => {
  const rows = readSequenceRows(result(ttRows())) as SequenceRow[];

  it("reads the rows, and refuses rows that are not a sequence", () => {
    expect(rows).toHaveLength(25);
    expect(readSequenceRows({ columns: ["source", "target"], rows: [] })).toBeNull();
  });

  it("orders the calls by the line of each hop, whatever order the rows come in", () => {
    const seq = sequenceOf(rows, "parts", PARTS);
    expect(seq.messages).toHaveLength(25);
    const calls = seq.messages.map((m) => `${m.label.verb}${m.label.rest}`);
    expect(calls).toEqual(TT.map((r) => r[6]));
  });

  it("nests each call under the one it runs in, and lists the applications in order of first appearance", () => {
    const seq = sequenceOf(rows, "parts", PARTS);
    expect(seq.participants.map((p) => p.key).slice(0, 4)).toEqual([
      "ts-gateway-service",
      "ts-preserve-service",
      "ts-security-service",
      "ts-order-service",
    ]);
    expect(seq.participants).toHaveLength(19);
    expect(seq.messages.map((m) => m.depth)).toEqual(TT.map((r) => r[1]));
    expect(seq.messages[6]?.parent).toBe(5);
    expect(seq.messages[0]?.end).toBe(24);
    expect(seq.messages.filter((m) => m.hypothesis).map((m) => m.n)).toEqual([5, 21]);
  });

  it("gives an activation from a call to its last descendant", () => {
    const seq = sequenceOf(rows, "parts", PARTS);
    expect(seq.activations).toContainEqual({ participant: "ts-travel-service", from: 5, to: 14, nest: 0 });
    expect(seq.activations).toContainEqual({ participant: "ts-preserve-service", from: 0, to: 24, nest: 0 });
  });

  it("draws classes grouped under their application, the route of the gateway as its own lifeline", () => {
    const seq = sequenceOf(rows, "classes", PARTS);
    expect(seq.messages).toHaveLength(25);
    expect(seq.participants[0]).toMatchObject({ label: "route", group: "ts-gateway-service" });
    expect(seq.participants.slice(1, 3).map((p) => p.label)).toEqual(["PreserveController", "PreserveServiceImpl"]);
    // a class never sits outside its application's group
    const groups = seq.participants.map((p) => p.group);
    for (const g of new Set(groups)) {
      const at = groups.flatMap((x, i) => (x === g ? [i] : []));
      expect((at[at.length - 1] ?? 0) - (at[0] ?? 0)).toBe(at.length - 1);
    }
    expect(seq.participants).toHaveLength(25);
    expect(seq.messages[6]?.label).toMatchObject({ verb: "getTickets", rest: " → queryForTravel" });
    // the implementation runs alongside its controller while it calls further
    const travel = seq.activations
      .filter((a) => a.from === 5)
      .map((a) => seq.participants.find((p) => p.key === a.participant)?.label);
    expect(travel).toEqual(["TravelController", "TravelServiceImpl"]);
  });

  it("gives the chain of a chosen call: what calls it, what it calls", () => {
    const seq = sequenceOf(rows, "parts", PARTS);
    expect(chainOf(seq, 7)).toEqual({ up: [1, 6], down: [8, 9, 10, 11] });
    expect(chainOf(seq, 99)).toEqual({ up: [], down: [] });
  });
});

describe("the application names above the classes", () => {
  const rows = readSequenceRows(result(ttRows())) as SequenceRow[];
  const seq = sequenceOf(rows, "classes", PARTS);
  // the bands of the class level, with the lifelines one pitch apart as on the screen
  const spans = (pitch: number): BandSpan[] => {
    const out: BandSpan[] = [];
    seq.participants.forEach((p, i) => {
      const x = 24 + pitch * i;
      const last = out[out.length - 1];
      if (last !== undefined && last.group === p.group) last.x1 = x;
      else out.push({ group: p.group ?? p.label, x0: x, x1: x });
    });
    return out;
  };

  it("cuts a name only after a hyphen, never shortening it", () => {
    expect(splitName("ts-assurance-service")).toEqual(["ts-assurance-", "service"]);
    expect(splitName("ts-consign-price-service")).toEqual(["ts-consign-", "price-service"]);
    expect(splitName("route")).toEqual(["route"]);
  });

  // 41 px at 1440x900, 53 px in full screen
  for (const [pitch, width] of [
    [41, 1022],
    [53, 1320],
  ] as const) {
    it(`never lets two names of one level touch, nor one of the first level reach the button (pitch ${pitch})`, () => {
      const labels = placeGroupLabels(spans(pitch), pitch, { left: 2, right: width - 2, button: width - 30 });
      expect(labels.map((l) => l.lines.join(""))).toEqual(spans(pitch).map((b) => b.group));
      for (const level of [0, 1]) {
        const on = labels.filter((l) => l.level === level);
        on.slice(1).forEach((l, i) => {
          const before = on[i] as (typeof on)[number];
          expect(l.left).toBeGreaterThanOrEqual(before.left + before.width);
        });
      }
      for (const l of labels.filter((x) => x.level === 0)) expect(l.left + l.width).toBeLessThanOrEqual(width - 30);
    });
  }

  it("keeps a name on the first level when its band holds it", () => {
    const wide: BandSpan[] = [{ group: "ts-preserve-service", x0: 24, x1: 24 + 3 * 41 }];
    expect(placeGroupLabels(wide, 41, { left: 2, right: 1000, button: 970 })[0]).toMatchObject({
      level: 0,
      lines: ["ts-preserve-service"],
    });
  });
});

// ------------------------------------------------------------------------------------------------------------------
// OFBiz, a monolith with declared components

const SO = "applications/order/src/main/java/org/apache/ofbiz/order";
const CS = "applications/product/src/main/java/org/apache/ofbiz/product";
const PR = "applications/manufacturing/src/main/java/org/apache/ofbiz/manufacturing";
const CA = "applications/marketing/src/main/java/org/apache/ofbiz/marketing";
const PA = "applications/party/src/main/java/org/apache/ofbiz/party";
const FW = "framework/base/src/main/java/org/apache/ofbiz/base";

const COMPONENTS = [
  { name: "Technical platform", paths: ["framework", "applications/datamodel"] },
  { name: "Sales orders", paths: ["applications/order"] },
  { name: "Catalogue and stock", paths: ["applications/product"] },
  { name: "Production", paths: ["applications/manufacturing"] },
  { name: "Campaigns", paths: ["applications/marketing"] },
  { name: "Customers and suppliers", paths: ["applications/party"] },
];
const MONO: SequenceContext = { components: COMPONENTS, shared: "Technical platform" };

const m = (dir: string, cls: string, name: string) => method(`${dir}/${cls}.java`, cls, name);
const REQUEST = ref("entry_point:ANY:/ordermgr/control/processorder", "entry_point");
const CREATE = m(SO, "CheckOutEvents", "createOrder");
const EXPLODE = m(SO, "CheckOutEvents", "explodeOrderItems");
const HELPER = m(SO, "CheckOutHelper", "createOrder~1");
const STORE = m(SO, "OrderServices", "createOrder");
const PRODRUN = m(PR, "ProductionRunServices", "createProductionRunFromConfiguration");
const STORE_WORKER = m(CS, "ProductStoreWorker", "getProductStore");
const LOCALE = m(FW, "UtilHttp", "getLocale");

const fileOf = (r: ViewElementRef) =>
  r.natural_key.startsWith("method:") ? r.natural_key.slice(7, r.natural_key.indexOf("#")) : null;

function hop(
  key: number[],
  caller: ViewElementRef,
  callee: ViewElementRef,
  extra: { services?: string[]; sites?: string[]; link?: string } = {},
): ViewCell[] {
  return [
    key,
    key.length,
    caller,
    callee,
    extra.link ?? "calls",
    "ofbiz",
    "ofbiz",
    caller === REQUEST ? "applications/order/webapp/ordermgr/WEB-INF/controller.xml" : fileOf(caller),
    fileOf(callee),
    null,
    key[key.length - 1] ?? null,
    extra.sites ?? (key.length > 0 ? [`${key[key.length - 1]}:9`] : null),
    extra.services ?? null,
    "asserted",
  ];
}

const OFBIZ: ViewCell[][] = [
  hop([], REQUEST, CREATE, { link: "code_implements" }),
  hop([475], CREATE, LOCALE),
  hop([475, 12], LOCALE, m(FW, "UtilProperties", "getMessage")),
  hop([493], CREATE, EXPLODE),
  hop([493, 552], EXPLODE, STORE_WORKER),
  hop([493, 552, 68], STORE_WORKER, m(FW, "EntityQuery", "use")),
  hop([493, 560], EXPLODE, m(SO, "CheckOutEvents", "notKept")),
  hop([496], CREATE, m(CA, "TrackingCodeEvents", "makeTrackingCodeOrders")),
  hop([502], CREATE, HELPER),
  hop([502, 703], HELPER, STORE, { services: ["storeOrder"] }),
  hop([502, 703, 294], STORE, m(SO, "OrderServices", "countProductQuantityOrdered"), {
    services: ["countProductQuantityOrdered"],
  }),
  // a service ECA: declared in secas.xml at line 25, it runs after storeOrder, after every call written in the method
  hop([502, 703, 25], STORE, m(SO, "OrderServices", "resetGrandTotal"), {
    services: ["resetGrandTotal"],
    sites: ["applications/order/servicedef/secas.xml:25"],
  }),
  hop([502, 703, 649], STORE, m(SO, "OrderServices", "createOrderNote"), { services: ["createOrderNote"] }),
  hop([502, 753], HELPER, PRODRUN, { services: ["createProductionRunFromConfiguration"] }),
  hop([502, 753, 2599], PRODRUN, m(FW, "Debug", "logInfo")),
  hop([502, 753, 2621], PRODRUN, m(CS, "ProductConfigWrapper", "isCompleted")),
  hop([502, 753, 2629], PRODRUN, m(CS, "ProductConfigWrapper", "getConfigId")),
  hop([502, 819], HELPER, m(PA, "ContactHelper", "getContactMechByType")),
  hop([502, 826], HELPER, m(PA, "ContactHelper", "getContactMechByPurpose")),
];

describe("OFBiz's processorder, a monolith", () => {
  const rows = readSequenceRows(result(OFBIZ)) as SequenceRow[];

  it("tells a call declared outside its method from one written in it", () => {
    expect(declaredOutside({ link: "calls", sites: ["applications/order/servicedef/secas.xml:25"] })).toBe(true);
    expect(declaredOutside({ link: "calls", sites: ["294:13"] })).toBe(false);
    expect(declaredOutside({ link: "calls_remote", sites: ["a/B.java:12"] })).toBe(false);
  });

  it("puts a service ECA after every call written in the method, then the calls under it", () => {
    const order = walk(hopTree(rows)).map((h) => methodOf(h.row.callee.natural_key)?.method ?? "request");
    const i = order.indexOf("resetGrandTotal");
    expect(order.indexOf("createOrderNote")).toBeLessThan(i);
    expect(order.indexOf("countProductQuantityOrdered")).toBeLessThan(i);
    expect(order[i + 1]).toBe("createProductionRunFromConfiguration");
    const eca = walk(hopTree(rows)).find((h) => h.outside);
    expect(orderKey(eca as Hop)).toEqual([502, 703, 1e9 + 25]);
  });

  it("counts calls between components under one message at the components level, the shared one last", () => {
    const seq = sequenceOf(rows, "components", MONO);
    expect(seq.participants.map((p) => p.key)).toEqual([
      "Sales orders",
      "Catalogue and stock",
      "Campaigns",
      "Production",
      "Customers and suppliers",
      "Technical platform",
    ]);
    expect(seq.messages.map((x) => `${x.from}>${x.to}:${x.rows.length}`)).toEqual([
      "Sales orders>Technical platform:1",
      "Sales orders>Catalogue and stock:1",
      "Catalogue and stock>Technical platform:1",
      "Sales orders>Campaigns:1",
      "Sales orders>Production:1",
      "Production>Technical platform:1",
      "Production>Catalogue and stock:2",
      "Sales orders>Customers and suppliers:2",
    ]);
    expect(seq.messages[2]?.parent).toBe(1);
    expect(seq.messages[6]?.label.verb).toBe("2 appels");
    // the entry's component answers the request from the first message to the last
    expect(seq.activations[0]).toEqual({ participant: "Sales orders", from: 0, to: 7, nest: 0 });
  });

  it("speaks of a screen and an action when the entry point is the command of a desktop screen", () => {
    const start = ref("entry_point:ANY:libs/stock/EntryDlg.cpp/ID_SAVE", "entry_point");
    const desktop = readSequenceRows({
      columns: [...COLUMNS, "entry_kind"],
      rows: [[...hop([], start, CREATE, { link: "code_implements" }), "windows_command"]],
    });
    const seq = sequenceOf(desktop ?? [], "classes", MONO);
    expect(seq.participants[0]).toMatchObject({ label: "écran", tag: "action", kind: "request" });
    expect(`${seq.messages[0]?.label.pre}${seq.messages[0]?.label.verb}`).toBe("action ID_SAVE");
  });

  it("keeps at the classes level what crosses a component, goes through the service engine, or leads to it", () => {
    const seq = sequenceOf(rows, "classes", MONO);
    const words = seq.messages.map((x) => `${x.label.pre}${x.label.verb}${x.label.rest}${x.label.tail}`);
    expect(words).toEqual([
      "requête processorder → createOrder",
      "explodeOrderItems",
      "getProductStore",
      "makeTrackingCodeOrders",
      "createOrder~1",
      "service storeOrder → createOrder",
      "service countProductQuantityOrdered",
      "service createOrderNote",
      "service resetGrandTotal · après storeOrder",
      "service createProductionRunFromConfiguration",
      "isCompleted · getConfigId",
      "getContactMechByType · getContactMechByPurpose",
    ]);
    expect(seq.messages[1]?.self).toBe(true);
    expect(seq.messages[8]?.outside).toBe(true);
    expect(seq.participants[0]).toMatchObject({ label: "navigateur", kind: "request" });
    expect([...new Set(seq.participants.slice(1).map((p) => p.group))]).toEqual([
      "Sales orders",
      "Catalogue and stock",
      "Campaigns",
      "Production",
      "Customers and suppliers",
    ]);
    // a class called again while it answers: its bar is nested
    expect(seq.activations.find((a) => a.from === 1)?.nest).toBe(1);
  });

  it("counts the calls into the shared component the same at both levels, and never enters it", () => {
    const cmp = sequenceOf(rows, "components", MONO);
    const cls = sequenceOf(rows, "classes", MONO);
    const drawn = cmp.messages.filter((x) => x.shared).reduce((s, x) => s + x.rows.length, 0);
    expect(drawn).toBe(3);
    expect(cls.sharedTotal).toBe(3);
    expect(cmp.sharedTotal).toBe(3);
    expect(cls.sharedCalls).toEqual([
      { from: "Catalogue and stock", count: 1 },
      { from: "Production", count: 1 },
      { from: "Sales orders", count: 1 },
    ]);
    expect(cls.messages.some((x) => x.to.startsWith("Technical platform"))).toBe(false);
  });

  it("draws a run of calls that each make the same calls once, with their count", () => {
    const many: ViewCell[][] = [hop([], REQUEST, CREATE, { link: "code_implements" })];
    const LEDGER = "applications/accounting/src/Ledger.java";
    const mark = m(LEDGER, "Ledger", "markChanged");
    const setter = (i: number) => m(CS, "Basket", `set${i}`);
    for (let i = 0; i < 80; i++) {
      many.push(hop([100 + i], CREATE, setter(i)));
      many.push(hop([100 + i, 5], setter(i), mark));
    }
    // one that goes on differently stays apart, with what it calls
    many.push(hop([300], CREATE, setter(300)));
    many.push(hop([300, 5], setter(300), m(LEDGER, "Ledger", "post")));
    const seq = sequenceOf(readSequenceRows(result(many)) as SequenceRow[], "classes", MONO);
    expect(seq.messages.map((x) => [x.rows.length, x.label.verb + x.label.rest, x.parent])).toEqual([
      [1, "processorder → createOrder", null],
      [80, "set0 · set1 · set2 · + 77 autres", 0],
      [80, "markChanged × 80", 1],
      [1, "set300", 0],
      [1, "post", 3],
    ]);
    expect(seq.hidden).toBe(0);
  });

  it("draws at most sixty messages at the classes level and counts the rest", () => {
    const many: ViewCell[][] = [hop([], REQUEST, CREATE, { link: "code_implements" })];
    for (let i = 0; i < CLASS_CAP + 10; i++) many.push(hop([100 + i], CREATE, m(CS, `Worker${i}`, "run")));
    const seq = sequenceOf(readSequenceRows(result(many)) as SequenceRow[], "classes", MONO);
    expect(seq.messages).toHaveLength(CLASS_CAP);
    expect(seq.hidden).toBe(11);
  });
});

describe("names and entries", () => {
  it("reads class and method from a method key, an overload's suffix as the hub has it", () => {
    expect(methodOf(`method:${SO}/CheckOutHelper.java#org.apache::CheckOutHelper::createOrder~1`)).toEqual({
      cls: "CheckOutHelper",
      method: "createOrder~1",
    });
    expect(lastSegment("/api/v1/users/id/{userId}")).toBe("id");
    expect(entryText("entry_point:ANY:/ordermgr/control/processorder")).toBe("/ordermgr/control/processorder");
    expect(entryText("entry_point:POST:/api/v1/x")).toBe("POST /api/v1/x");
  });

  it("ranks the entries of a monolith by the components their code reaches, the shared one aside", () => {
    const e = (key: string, methods: number, areas: string[]) => [ref(key, "entry_point"), "ofbiz", 0, methods, areas];
    const res = {
      columns: ["entry", "part", "remote", "methods", "areas"],
      rows: [
        e("entry_point:ANY:/a", 90, ["applications/order/", "framework/base/"]),
        e("entry_point:ANY:/b", 40, ["applications/order/", "applications/product/", "applications/party/"]),
        e("entry_point:ANY:/c", 50, ["applications/order/", "applications/product/", "applications/party/"]),
      ] as ViewCell[][],
    };
    const entries = readEntries(res) as SequenceEntry[];
    expect(rankEntries(entries, MONO).map((x) => x.key)).toEqual([
      "entry_point:ANY:/c",
      "entry_point:ANY:/b",
      "entry_point:ANY:/a",
    ]);
    expect(rankEntries(entries, PARTS).map((x) => x.key)).toEqual(entries.map((x) => x.key));
  });
});

describe("the header of a journey through many components", () => {
  const names = Array.from({ length: 20 }, (_, i) =>
    i % 3 === 0
      ? `Domain ${i} (planning and forecasting)`
      : i % 3 === 1
        ? `Interoperability gateway ${i}`
        : `Stock ${i}`,
  );
  const participants = names.map((label) => ({
    key: label,
    label,
    group: null,
    kind: "component" as const,
    shared: false,
  }));
  const seq = (n: number) => ({
    level: "components" as const,
    participants: participants.slice(0, n),
    messages: [],
    activations: [],
    hidden: 0,
    sharedCalls: [],
    sharedTotal: 0,
  });

  it.each([
    [20, 1030],
    [20, 1510],
    [10, 1030],
    [5, 1030],
    [2, 700],
  ])("%i pills in %i px never overlap and hold their whole name", (n, width) => {
    const g = geometry(seq(n), { width, height: 640, full: false });
    const boxes = pillBoxes(seq(n), g);
    for (const a of boxes) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + a.w).toBeLessThanOrEqual(g.width);
      expect(a.y + a.h).toBeLessThanOrEqual(g.head);
      expect(a.lines.join("").replaceAll(" ", "")).toBe(a.p.label.replaceAll(" ", ""));
      for (const l of a.lines) expect(l.length * 7).toBeLessThanOrEqual(a.w - 16);
      for (const b of boxes)
        if (a !== b)
          expect(
            a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h,
            `${a.p.key} / ${b.p.key}`,
          ).toBe(false);
    }
  });

  it("fits ten components in the card without scrolling sideways", () => {
    expect(geometry(seq(10), { width: 1030, height: 640, full: false }).fits).toBe(true);
  });
});

describe("the name of an entry point", () => {
  it("is its caption when the label says more than the path", () => {
    const key = "entry_point:ANY:/desk/StockDialog.cpp#StockDialog/IDC_SAVE/BN_CLICKED";
    expect(captionOf(key, "Save (StockDialog::OnSave)")).toEqual({ caption: "Save", code: "StockDialog::OnSave" });
    expect(captionOf(key, "Save all")).toEqual({ caption: "Save all", code: null });
    expect(entryText(key, "Save (StockDialog::OnSave)")).toBe("Save (StockDialog::OnSave)");
  });
  it("stays the path when the label only repeats it", () => {
    for (const label of [
      "",
      "/stock/save",
      "POST /stock/save",
      "/stock/save (StockServlet)",
      "entry_point:POST:/stock/save",
    ])
      expect(captionOf("entry_point:POST:/stock/save", label)).toBeNull();
    expect(entryText("entry_point:POST:/stock/save", "/stock/save")).toBe("POST /stock/save");
  });
});
