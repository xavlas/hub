# toyfront: a second toy repository that calls toyapp over HTTP

A small repository of the same toy application as `fixtures/toy-webapp`, written for the remote calls of
`producers/web-ui` (`calls_remote`, `web_ui@1.3.0`, `docs/SOLO-BRIEF.md` lot L6). It is never built or run: the reader
reads its files. Application anchor `application:toyfront`, repository `repository:toyfront`, a part of the same
platform as `application:toyapp` (`kanopai app add toyfront --in <platform> --own-repo`). The order application is
supposed deployed under the context path `/toyapp`.

| Files | What they exercise |
|---|---|
| `src/main/resources/application.properties` | the base URL of the order application (`orders.base-url`) and a key whose value is a placeholder of the first one (`customers.base-url=${orders.base-url}`) |
| `.env.development` | the base URL of the browser front (`VITE_ORDERS_API`) |
| `src/main/java/com/toyfront/gateway/OrdersGateway.java` | RestTemplate calls with a base injected by `@Value`: `getForObject` with a run-time segment (`GET /ws/orders/{id}/status`), `exchange` with `HttpMethod.POST` and a URI variable (`/ws/orders/{id}/cancel`), `postForObject` on a constant of the class (`/order.do?task=save`, a dispatch value), a SOAP service with two operations (`/ws/shipping`: ambiguity gap), a path no entry point serves (`/ws/orders/{id}/invoice`: gap), and `delete` on a path served only by `GET` (gap) |
| `src/main/java/com/toyfront/gateway/CustomersClient.java` | a Feign client whose `url` is `${customers.base-url}`: `GET /ws/rest/customers/{id}` |
| `web/src/api/orders.ts` | `fetch` and `axios.post` with template literals over `import.meta.env.VITE_ORDERS_API`, and a `fetch` with a `method` option on a dispatch value (`/customer.do?command=edit`) |

`producers/web-ui/test/remote.test.ts` asserts what the reader finds: seven links (two exact, five guesses) and three
declared gaps, the delta checked by the kernel's validation against the entry points of `web_ui/toyapp`.
