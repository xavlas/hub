// The graphs of fixtures/toy-webapp the chain reads, in the shapes the hub returns: the entry points of web_ui/toyapp
// and the code that implements them (as producers/web-ui writes them), the calls between the Java methods (as
// CodeGraph would make them from the sources), the accesses of data_access/toyapp (Hibernate mapping of Order, the
// SQL of OrderDao) and the relations of database/toyapp. Keys follow the ontologies; every call listed is in the
// sources, except where a comment says the test adds it.
import type { ElementView } from "@kanopai/server/contract";
import { MemoryHub } from "../src/hub.ts";
import { link, node } from "./fixture.ts";

export const W = "web_ui/toyapp";
export const TT = "technical/toyapp";
export const DAT = "data_access/toyapp";
export const DBT = "database/toyapp";
export const AUD = "database/toyapp-audit";

const J = "src/main/java/com/toyapp";

/** A Java method or class node of technical/toyapp: "<kind>:<path>#<package>::<Type>[::<member>]". */
export function java(kind: string, path: string, pkg: string, type: string, member?: string, line = 10): ElementView {
  const qn = member === undefined ? `${pkg}::${type}` : `${pkg}::${type}::${member}`;
  const file = `${J}/${path}`;
  return node(TT, kind, `${kind}:${file}#${qn}`, {
    name: member ?? type,
    qualified_name: qn,
    file_path: file,
    start_line: line,
    end_line: line + 5,
  });
}

export const resourceCancel = java("method", "web/OrderResource.java", "com.toyapp.web", "OrderResource", "cancel", 25);
export const resourceStatus = java("method", "web/OrderResource.java", "com.toyapp.web", "OrderResource", "status", 19);
export const servlet = java("class", "web/OrderServlet.java", "com.toyapp.web", "OrderServlet", undefined, 12);
export const servletPost = java("method", "web/OrderServlet.java", "com.toyapp.web", "OrderServlet", "doPost", 25);
export const servletList = java("method", "web/OrderServlet.java", "com.toyapp.web", "OrderServlet", "list", 44);
export const homeGet = java("method", "web/HomeServlet.java", "com.toyapp.web", "HomeServlet", "doGet", 15);
export const serviceFind = java(
  "method",
  "service/OrderService.java",
  "com.toyapp.service",
  "OrderService",
  "find",
  22,
);
export const serviceCancel = java(
  "method",
  "service/OrderService.java",
  "com.toyapp.service",
  "OrderService",
  "cancel",
  32,
);
export const serviceStatus = java(
  "method",
  "service/OrderService.java",
  "com.toyapp.service",
  "OrderService",
  "status",
  40,
);
export const serviceOpen = java(
  "method",
  "service/OrderService.java",
  "com.toyapp.service",
  "OrderService",
  "findOpen",
  18,
);
export const engineExecute = java("method", "engine/Engine.java", "com.toyapp.engine", "Engine", "execute", 15);
export const daoFind = java("method", "dao/OrderDao.java", "com.toyapp.dao", "OrderDao", "find", 26);
export const daoOpen = java("method", "dao/OrderDao.java", "com.toyapp.dao", "OrderDao", "findOpen", 20);
export const orderClass = java("class", "model/Order.java", "com.toyapp.model", "Order", undefined, 8);
export const orderStatus = java("field", "model/Order.java", "com.toyapp.model", "Order", "status", 14);

export const EP = {
  cancel: node(W, "entry_point", "entry_point:POST:/ws/orders/{id}/cancel"),
  status: node(W, "entry_point", "entry_point:GET:/ws/orders/{id}/status"),
  list: node(W, "entry_point", "entry_point:ANY:/order.do?task=list"),
  servlet: node(W, "entry_point", "entry_point:ANY:/order.do"),
  home: node(W, "entry_point", "entry_point:ANY:/home"),
  help: node(W, "entry_point", "entry_point:ANY:/home?action=help"),
};
export const detailJsp = node(W, "template", "template:WEB-INF/jsp/order/detail.jsp");

export const ORDERS = node(DBT, "table", "table:ORDERS");
export const ORDERS_STATUS = node(DBT, "column", "column:ORDERS.STATUS");
export const ORDER_LINE = node(DBT, "table", "table:ORDER_LINE");
export const RECALC = node(DBT, "procedure", "procedure:PKG_ORDER.RECALC");
export const ORDER_AUDIT = node(AUD, "table", "table:ORDER_AUDIT");
export const ORDER_AUDIT_ID = node(AUD, "column", "column:ORDER_AUDIT.ORDER_ID");

export interface ToyChain {
  nodes: ElementView[];
  links: ElementView[];
  graphs: Record<string, { ontology: string; version: number; scope?: readonly string[] }>;
}

export function toyChain(): ToyChain {
  const nodes = [
    resourceCancel,
    resourceStatus,
    servlet,
    servletPost,
    servletList,
    homeGet,
    serviceFind,
    serviceCancel,
    serviceStatus,
    serviceOpen,
    engineExecute,
    daoFind,
    daoOpen,
    orderClass,
    orderStatus,
    ...Object.values(EP),
    detailJsp,
    ORDERS,
    ORDERS_STATUS,
    ORDER_LINE,
    RECALC,
    ORDER_AUDIT,
    ORDER_AUDIT_ID,
  ];
  const links = [
    // web_ui: what implements each entry point (the status of OrderResource is matched by a guess here).
    link(W, "code_implements", resourceCancel, EP.cancel),
    link(W, "code_implements", resourceStatus, EP.status, {}, "hypothesis"),
    link(W, "code_implements", servletList, EP.list),
    link(W, "code_implements", servlet, EP.servlet),
    link(W, "code_implements", homeGet, EP.help),
    link(W, "calls_ajax", detailJsp, EP.cancel),
    // technical: the calls of the sources.
    link(TT, "calls", resourceCancel, serviceFind),
    link(TT, "calls", resourceCancel, serviceCancel),
    link(TT, "calls", resourceStatus, serviceStatus),
    link(TT, "calls", serviceCancel, engineExecute),
    link(TT, "calls", serviceFind, daoFind),
    link(TT, "calls", serviceStatus, daoFind),
    link(TT, "calls", serviceOpen, daoOpen),
    link(TT, "calls", servletPost, servletList),
    link(TT, "calls", servletList, serviceOpen),
    link(TT, "contains", servlet, servletPost),
    link(TT, "contains", servlet, servletList),
    link(TT, "references", daoFind, orderClass),
    link(TT, "contains", orderClass, orderStatus),
    // data_access: Order.hbm.xml maps the class to ORDERS and its status to the column; findOpen selects ORDERS.
    link(DAT, "row_mapping", orderClass, ORDERS, { mechanism: "hibernate_mapping", mapped_name: "ORDERS" }),
    link(DAT, "row_mapping", orderStatus, ORDERS_STATUS, { mechanism: "hibernate_mapping", mapped_name: "STATUS" }),
    link(DAT, "embedded_sql", daoOpen, ORDERS, {
      operations: ["select"],
      host: "hibernate",
      occurrences: 1,
      sites: [`${J}/dao/OrderDao.java:21`],
    }),
    link(DAT, "embedded_sql", daoOpen, ORDERS_STATUS, {
      operations: ["select"],
      host: "hibernate",
      occurrences: 1,
      sites: [`${J}/dao/OrderDao.java:21`],
    }),
  ];
  return {
    nodes,
    links,
    graphs: {
      [W]: { ontology: "web_ui@1.2.0", version: 1 },
      [TT]: { ontology: "technical@1.0.0", version: 1 },
      [DAT]: { ontology: "data_access@1.3.0", version: 1 },
      [DBT]: { ontology: "database@1.1.0", version: 1, scope: ["application:toyapp"] },
      [AUD]: { ontology: "database@1.1.0", version: 1, scope: ["application:toyapp"] },
    },
  };
}

export function hubOf(t: ToyChain): MemoryHub {
  return new MemoryHub(t.nodes, t.links, t.graphs);
}
