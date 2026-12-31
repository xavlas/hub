// The toy OFBiz codebase of the tests: a copy of fixtures/toy-ofbiz in a temporary directory, with the files that
// belong to the other areas of the fixture written here (service definitions, Java sources, scripts) so that this
// reader's tests do not depend on them, and the technical graph CodeGraph would make of the Java and the scripts.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryTechnicalIndex, type TechFile, type TechSymbol } from "@kanopai/producer-data-access/hub";

export const FIXTURE = fileURLToPath(new URL("../../../../fixtures/toy-ofbiz/", import.meta.url)).replace(/\/$/, "");
export const TECHNICAL_GRAPH = "technical/ofbiz";

export const SERVICES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<services xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
    <service name="findToys" engine="java"
            location="org.apache.ofbiz.toy.ToyServices" invoke="findToys" auth="true">
        <description>Find toys</description>
        <attribute name="toyId" type="String" mode="IN" optional="true"/>
    </service>
    <service name="reindexToys" engine="entity-auto" default-entity-name="Toy" invoke="update" auth="true">
        <auto-attributes include="pk" mode="IN"/>
    </service>
    <service name="archiveToys" engine="groovy"
            location="component://toy/groovyScripts/ArchiveToys.groovy" invoke="archiveToys">
        <description>Archive toys</description>
    </service>
    <service name="legacyToys" engine="simple"
            location="component://toy/script/toyLegacy.xml" invoke="legacyToys"/>
</services>
`;

export const TOY_SERVICES_JAVA = `package org.apache.ofbiz.toy;

import java.util.Map;

public class ToyServices {
    public static Map<String, Object> findToys(Object dctx, Map<String, ? extends Object> context) {
        return null;
    }
}
`;

export const TOY_EVENTS_JAVA = `package org.apache.ofbiz.toy;

public class ToyEvents {
    public static String updateToy(Object request, Object response) {
        return "success";
    }
}
`;

/** The second component of the fixture, in the framework: what the toy's decorator location points to. */
export const COMMON_COMPONENT_XML = readFileSync(join(FIXTURE, "framework/common/ofbiz-component.xml"), "utf8");
export const COMMON_SCREENS_XML = readFileSync(join(FIXTURE, "framework/common/widget/CommonScreens.xml"), "utf8");

export const COMMON_CONTROLLER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<site-conf>
    <request-map uri="main">
        <response name="success" type="view" value="main"/>
    </request-map>
    <view-map name="main" type="screen" page="component://common/widget/CommonScreens.xml#GlobalDecorator"/>
</site-conf>
`;

export interface Toy {
  root: string;
  cleanup(): void;
}

/**
 * Copies the fixture and writes `extra` (path -> content, relative to the root) over it. The second component of the
 * fixture (framework/common) stays only when `withCommon` is set, and then gets a controller for its web application.
 */
export function toy(extra: Record<string, string> = {}, withCommon = false): Toy {
  const root = mkdtempSync(join(tmpdir(), "ofbiz-screens-"));
  cpSync(FIXTURE, root, { recursive: true });
  if (!withCommon) rmSync(join(root, "framework/common"), { recursive: true, force: true });
  const files: Record<string, string> = {
    "applications/toy/servicedef/services.xml": SERVICES_XML,
    "applications/toy/src/main/java/org/apache/ofbiz/toy/ToyServices.java": TOY_SERVICES_JAVA,
    "applications/toy/src/main/java/org/apache/ofbiz/toy/ToyEvents.java": TOY_EVENTS_JAVA,
    "applications/toy/groovyScripts/ToyList.groovy": "// list\n",
    "applications/toy/groovyScripts/ArchiveToys.groovy": "def archiveToys() {\n}\n",
    ...(withCommon ? { "framework/common/webapp/common/WEB-INF/controller.xml": COMMON_CONTROLLER_XML } : {}),
    ...extra,
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** A Java file as CodeGraph makes it: the class and its methods, names "<package>::<Class>[::<method>]". */
export function javaFile(path: string, root: string): [string, Omit<TechFile, "key">] {
  const text = readFileSync(join(root, path), "utf8");
  const pkg = /^package\s+([\w.]+);/m.exec(text)?.[1] ?? "";
  const cls = /public class (\w+)/.exec(text)?.[1] ?? "";
  const lines = text.split("\n");
  const symbols: TechSymbol[] = [
    {
      key: `class:${path}#${pkg}::${cls}`,
      type: "class",
      name: cls,
      qualifiedName: `${pkg}::${cls}`,
      startLine: lines.findIndex((l) => l.includes(`class ${cls}`)) + 1,
      endLine: lines.length,
    },
  ];
  lines.forEach((l, i) => {
    const m = /public static \S+ (\w+)\(/.exec(l) ?? /public static \S+<[^>]*> (\w+)\(/.exec(l);
    const name = m?.[1];
    if (name)
      symbols.push({
        key: `method:${path}#${pkg}::${cls}::${name}`,
        type: "method",
        name,
        qualifiedName: `${pkg}::${cls}::${name}`,
        startLine: i + 1,
        endLine: i + 3,
      });
  });
  return [path, { symbols, truncated: false }];
}

/**
 * What the technical graph holds of the toy: the two Java classes and the file node of ToyList.groovy (no Groovy
 * symbols, as CodeGraph reads none), plus the symbols a Groovy reader would add for the files in `symbols`.
 */
export function technicalFiles(
  root: string,
  groovy: string[] = ["applications/toy/groovyScripts/ToyList.groovy"],
  symbols: Record<string, TechSymbol[]> = {},
): Record<string, Omit<TechFile, "key">> {
  const files: Record<string, Omit<TechFile, "key">> = Object.fromEntries([
    javaFile("applications/toy/src/main/java/org/apache/ofbiz/toy/ToyServices.java", root),
    javaFile("applications/toy/src/main/java/org/apache/ofbiz/toy/ToyEvents.java", root),
  ]);
  for (const g of groovy) files[g] = { symbols: symbols[g] ?? [], truncated: false };
  return files;
}

export function technical(root: string, groovy?: string[], symbols?: Record<string, TechSymbol[]>) {
  return new MemoryTechnicalIndex(TECHNICAL_GRAPH, technicalFiles(root, groovy, symbols));
}
