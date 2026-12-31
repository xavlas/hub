// The application without its router: main.tsx wraps it in BrowserRouter (basename /app), the tests in MemoryRouter.
// /app is the control tower: Explorer (landing), Views, Catalog, Hub, inside one frame.
// The process viewer is loaded on demand by the processus form of a view, so that bpmn-js and its CSS are a chunk of
// their own (test/lazy-bpmn.test.ts checks that no other screen imports them statically).
import { Route, Routes } from "react-router";
import { ToastProvider } from "./components/Toast.tsx";
import { CatalogPage } from "./tower/catalog/CatalogPage.tsx";
import { ExplorerPage } from "./tower/explorer/ExplorerPage.tsx";
import { TowerFrame, TowerPage } from "./tower/Frame.tsx";
import { HubPage } from "./tower/hub/HubPage.tsx";
import { KeyGate } from "./tower/KeyGate.tsx";
import { TOWER_PATHS } from "./tower/paths.ts";
import { Empty } from "./tower/ui/Await.tsx";
import { ChangePage } from "./tower/views/change/ChangePage.tsx";
import { MapPage } from "./tower/views/map/MapPage.tsx";
import { ProcessPage } from "./tower/views/process/ProcessPage.tsx";
import { SequencePage } from "./tower/views/sequence/SequencePage.tsx";
import { ViewPage } from "./tower/views/ViewPage.tsx";
import { ViewsPage } from "./tower/views/ViewsPage.tsx";

function NotFound() {
  return (
    <TowerPage crumbs={[{ label: "Page inconnue" }]} provenance="Rien n'est lu dans le hub.">
      <Empty>Cette page n'existe pas.</Empty>
    </TowerPage>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<TowerFrame />}>
        <Route index element={<ExplorerPage />} />
        <Route path={TOWER_PATHS.views} element={<ViewsPage />} />
        <Route path={TOWER_PATHS.sequence} element={<SequencePage />} />
        <Route path={TOWER_PATHS.map} element={<MapPage />} />
        <Route path={TOWER_PATHS.process} element={<ProcessPage />} />
        <Route path={TOWER_PATHS.change} element={<ChangePage />} />
        <Route path={TOWER_PATHS.view} element={<ViewPage />} />
        <Route path={TOWER_PATHS.catalog} element={<CatalogPage />} />
        <Route path={TOWER_PATHS.hub} element={<HubPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <ToastProvider>
      <KeyGate>
        <AppRoutes />
      </KeyGate>
    </ToastProvider>
  );
}
