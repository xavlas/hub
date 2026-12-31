// What each ontology of the catalog is, in the words of a consultant: the French name shown above the graph id on the
// cards. An ontology the table does not know keeps its own name (a hub may publish others).

export const ONTOLOGY_NAMES: Readonly<Record<string, string>> = {
  technical: "Code",
  web_ui: "Écrans et URL",
  transaction_engine: "Services",
  data_access: "Accès aux données",
  database: "Base de données",
  process: "Processus",
  functional: "Fonctionnel",
  initiative: "Initiative",
  workshop: "Ateliers",
  governance: "Gouvernance",
  view: "Vues",
  anchors: "Ancres",
};

/** The order a newcomer reads an application in: the code, what the users see, the services, the data, the business. */
export const ontologyName = (ontology: string): string => ONTOLOGY_NAMES[ontology] ?? ontology;
