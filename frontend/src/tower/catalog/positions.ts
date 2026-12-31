// Positions fixed by hand for the delivered ontologies whose automatic placement reads badly (decision 15 of
// docs/VIEWS-BRIEF.md), by ontology name for all its versions. A type missing here (added by a later version, or the
// types of a mission ontology) is placed by the automatic rule after the fixed ones. A box of another ontology is
// named "onto:<name>". `links` names, for a link type, the pair of ends the schema draws it between (the others are
// read in the panel) when the first pair the rule takes says less.
export interface FixedPlacement {
  types?: Record<string, readonly [col: number, row: number]>;
  links?: Record<string, readonly [source: string, target: string]>;
}

export const POSITIONS: Readonly<Record<string, FixedPlacement>> = {
  // application at the centre: what concerns it above and beside, its repositories under it
  anchors: {
    types: {
      project: [0, 0],
      workshop: [1, 0],
      application: [1, 1],
      team: [2, 1],
      external_system: [0, 2],
      repository: [2, 2],
    },
    // « same anchor » joins two anchors of one kind; drawn on application, the one every graph is scoped by
    links: { same_anchor: ["application", "application"] },
  },
  // the mockup's arrangement: the descriptor above the code it binds, the code beside the database it reaches
  data_access: {
    types: {
      descriptor: [0, 0],
      "onto:technical": [0, 1],
      "onto:database": [1, 1],
      unindexed_file: [0, 2],
      unresolved_object: [1, 2],
    },
  },
  // table at the centre, what points to it around; three columns rather than four so the names stay readable
  database: {
    types: {
      schema: [0, 0],
      trigger: [1, 0],
      synonym: [2, 0],
      index: [0, 1],
      table: [1, 1],
      view: [2, 1],
      column: [0, 2],
      sql_file: [1, 2],
      package: [2, 2],
      undefined_object: [0, 3],
      package_body: [2, 3],
    },
  },
  // the rule spreads functional over five columns; folded into three, screen in the middle
  functional: {
    types: {
      document: [0, 0],
      change: [1, 0],
      "onto:technical": [2, 0],
      module: [0, 1],
      screen: [1, 1],
      business_rule: [2, 1],
      "onto:database": [0, 2],
      treatment: [1, 2],
      requirement: [2, 2],
      webservice: [0, 3],
      unresolved_reference: [1, 3],
    },
  },
  // process of the other ontology in the middle: the initiative, its epics and its anchoring points all lead to it
  initiative: {
    types: {
      "onto:workshop": [0, 0],
      initiative: [1, 0],
      brief: [2, 0],
      epic: [0, 1],
      "onto:process": [1, 1],
      anchoring_point: [2, 1],
      user_story: [0, 2],
      "onto:transaction_engine": [1, 2],
      "onto:technical": [2, 2],
      impact: [0, 3],
      need: [1, 3],
      gate: [2, 3],
      "onto:web_ui": [0, 4],
      unresolved_reference: [1, 4],
    },
  },
  // task in the middle, the four ontologies that realise it above and beside it
  process: {
    types: {
      "onto:functional": [0, 0],
      "onto:technical": [1, 0],
      "onto:web_ui": [2, 0],
      lane: [0, 1],
      task: [1, 1],
      "onto:transaction_engine": [2, 1],
      process: [0, 2],
      event: [1, 2],
      data_object: [2, 2],
      gateway: [0, 3],
      unresolved_reference: [2, 3],
    },
  },
  // technical above step, which it implements and which its actions use; check and action beside step
  transaction_engine: {
    types: {
      "onto:technical": [1, 0],
      action: [2, 0],
      transaction: [0, 1],
      step: [1, 1],
      check: [2, 1],
      unresolved_reference: [1, 2],
    },
  },
  // talks_to is drawn to the external systems of anchors, which the part's own loop (uses_library) would hide
  landscape: {
    links: { talks_to: ["part", "onto:anchors"] },
  },
  // Every link of technical may join any two code elements: each is drawn between the pair that says most of it,
  // around class and method; the 14 kinds of symbol no drawn link touches stand in the block under the schema.
  technical: {
    types: {
      file: [0, 0],
      module: [1, 0],
      function: [2, 0],
      interface: [0, 1],
      class: [1, 1],
      method: [1, 2],
      field: [2, 2],
      // three columns, so that the schema keeps a readable size: the screens under the code
      component: [0, 2],
      route: [0, 3],
    },
    links: {
      contains: ["class", "method"],
      calls: ["method", "method"],
      overrides: ["method", "method"],
      imports: ["file", "module"],
      exports: ["file", "module"],
      extends: ["class", "class"],
      implements: ["class", "interface"],
      references: ["method", "field"],
      type_of: ["field", "class"],
      returns: ["method", "class"],
      instantiates: ["method", "class"],
      decorates: ["function", "class"],
      navigates: ["component", "route"],
    },
  },
  // technical straight above template, so that the gap between template and entry_point keeps only their own links
  web_ui: {
    types: {
      "onto:technical": [0, 0],
      // a wider gap between template and entry_point: the names of both directions stand in it
      template: [0, 1],
      entry_point: [1.35, 1],
      unresolved_reference: [0.65, 2],
    },
  },
};
