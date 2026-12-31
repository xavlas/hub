// The toy OFBiz checkout of the tests: a copy of fixtures/toy-ofbiz in a temporary directory, with the Groovy files the
// reader is tested on written over it (a script with two defs and a duplicate, a class with methods, a file under
// src/test, a file under no component). The fixture itself holds one script, ToyOrders.groovy, which has no def and no class.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE = fileURLToPath(new URL("../../../../fixtures/toy-ofbiz/", import.meta.url)).replace(/\/$/, "");

export const ORDERS = "applications/toy/src/main/groovy/ToyOrders.groovy";
export const SCRIPTS = "applications/toy/groovyScripts/ToyScripts.groovy";
export const HELPER = "applications/toy/src/main/groovy/org/apache/ofbiz/toy/ToyHelper.groovy";
export const TEST_FILE = "applications/toy/src/test/groovy/ToyTest.groovy";

export const SCRIPTS_SOURCE = `// Toy services written as scripts.
import org.apache.ofbiz.entity.GenericValue

def archiveToys() {
    List toys = from('Toy').queryList()
    return success()
}

Map createToy() {
    return success()
}

def createToy(Map context) {
    return success()
}
`;

export const HELPER_SOURCE = `package org.apache.ofbiz.toy

class ToyHelper {
    static String label(String name) {
        return "toy \${name}"
    }

    Map<String, Object> describe(GenericValue toy) {
        return [id: toy.toyId]
    }
}
`;

export interface Toy {
  root: string;
  cleanup(): void;
}

export function toy(extra: Record<string, string> = {}): Toy {
  const root = mkdtempSync(join(tmpdir(), "ofbiz-groovy-"));
  cpSync(FIXTURE, root, { recursive: true });
  const files: Record<string, string> = {
    [SCRIPTS]: SCRIPTS_SOURCE,
    [HELPER]: HELPER_SOURCE,
    [TEST_FILE]: "def testSomething() { }\n",
    "tools/loose.groovy": "def notInAComponent() { }\n",
    ...extra,
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
