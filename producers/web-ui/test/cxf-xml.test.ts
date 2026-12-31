// The reader of Spring XML for the CXF endpoints, and the resolution of the resource locations that lead to a file.
import { describe, expect, it } from "vitest";
import { contextLocations, globToRegExp, parseXml, readCxfXml, resolveLocation } from "../src/cxf-xml.ts";

describe("parseXml", () => {
  it("reads elements, attributes, the namespace of each prefix and the line of each start tag", () => {
    const root = parseXml(
      [
        '<?xml version="1.0"?>',
        "<!-- <a:skipped/> -->",
        '<r xmlns:a="urn:a" xmlns="urn:d">',
        "  <a:one x=\"1 &amp; 2\" y='q'/>",
        "  <two><three/></two>",
        "</r>",
      ].join("\n"),
    );
    const r = root.children[0];
    expect(r).toMatchObject({ name: "r", uri: "urn:d", line: 3 });
    expect(r?.children.map((c) => [c.name, c.local, c.uri, c.line])).toEqual([
      ["a:one", "one", "urn:a", 4],
      ["two", "two", "urn:d", 5],
    ]);
    expect(r?.children[0]?.attrs).toEqual({ x: "1 & 2", y: "q" });
    expect(r?.children[1]?.children[0]?.name).toBe("three");
  });

  it("ignores a stray closing tag and a doctype with an internal subset", () => {
    const root = parseXml('<!DOCTYPE r [<!ENTITY e "x">]><r></zzz><a/></r>');
    expect(root.children[0]?.children.map((c) => c.name)).toEqual(["a"]);
  });
});

describe("readCxfXml", () => {
  const ns =
    'xmlns:jaxws="http://cxf.apache.org/jaxws" xmlns:jx="http://cxf.apache.org/jaxrs" xmlns:s="http://www.springframework.org/schema/beans"';

  it("reads the beans with their aliases, the parent and the class of a nested class", () => {
    const x = readCxfXml(
      `<beans ${ns}>
         <bean id="a" name="b, c" class="p.Outer$Inner"/>
         <bean id="d" parent="a"/>
         <alias name="a" alias="e"/>
         <bean class="p.Anonymous"/>
       </beans>`,
    );
    expect(x.beans).toEqual([
      { ids: ["a", "b", "c"], className: "p.Outer.Inner", parent: null, line: 2 },
      { ids: ["d"], className: null, parent: "a", line: 3 },
      { ids: ["e"], className: null, parent: "a", line: 4 },
    ]);
  });

  it("reads <jaxws:endpoint> by its namespace, whatever the prefix, and the forms of its implementor", () => {
    const x = readCxfXml(
      `<beans ${ns}>
         <jaxws:endpoint implementor="#svc" address="/a"/>
         <jaxws:endpoint implementor="p.Impl" serviceClass="p.Port" address="/b"/>
         <jaxws:endpoint address="/c"><jaxws:implementor><ref bean="svc"/></jaxws:implementor></jaxws:endpoint>
       </beans>`,
    );
    expect(x.endpoints).toEqual([
      { address: "/a", implementor: { ref: "svc", className: null }, serviceClass: null, line: 2 },
      { address: "/b", implementor: { ref: null, className: "p.Impl" }, serviceClass: "p.Port", line: 3 },
      { address: "/c", implementor: { ref: "svc", className: null }, serviceClass: null, line: 4 },
    ]);
  });

  it("reads <jaxrs:server> under any prefix with its service beans, and the imports", () => {
    const x = readCxfXml(
      `<beans ${ns}>
         <import resource="classpath:other.xml"/>
         <jx:server address="/rest"><jx:serviceBeans><ref bean="r"/><bean class="p.R"/></jx:serviceBeans></jx:server>
         <jx:server serviceClass="p.S"/>
       </beans>`,
    );
    expect(x.imports).toEqual(["classpath:other.xml"]);
    expect(x.servers).toEqual([
      {
        address: "/rest",
        beans: [
          { ref: "r", className: null },
          { ref: null, className: "p.R" },
        ],
        line: 3,
      },
      { address: null, beans: [{ ref: null, className: "p.S" }], line: 4 },
    ]);
  });

  it("does not take an element of another namespace for an endpoint", () => {
    const x = readCxfXml('<beans xmlns:o="urn:other"><o:endpoint address="/a" implementor="#x"/></beans>');
    expect(x.endpoints).toEqual([]);
  });
});

describe("contextLocations", () => {
  it("lists the Spring files of the context parameter and of a CXF servlet, split on blanks and commas", () => {
    const webXml = `<web-app>
      <!-- <param-name>contextConfigLocation</param-name><param-value>ignored.xml</param-value> -->
      <context-param><param-name>contextConfigLocation</param-name>
        <param-value>classpath:a.xml, /WEB-INF/b.xml
          classpath*:c/*.xml</param-value></context-param>
      <servlet><init-param><param-name>config-location</param-name><param-value>/WEB-INF/cxf.xml</param-value></init-param></servlet>
    </web-app>`;
    expect(contextLocations(webXml)).toEqual([
      "classpath:a.xml",
      "/WEB-INF/b.xml",
      "classpath*:c/*.xml",
      "/WEB-INF/cxf.xml",
    ]);
  });
});

describe("globToRegExp and resolveLocation", () => {
  const files = [
    "app/WEB-INF/a.xml",
    "app/WEB-INF/sub/b.xml",
    "mod/src/main/resources/spring/c.xml",
    "mod/src/main/resources/spring/d.xml",
    "other/spring/c.xml",
    "openapi.json",
    "docs/openapi.json",
  ];

  it("matches * inside a segment, ** across segments and ? for one character", () => {
    expect(globToRegExp("**/openapi.json").test("openapi.json")).toBe(true);
    expect(globToRegExp("**/openapi.json").test("docs/openapi.json")).toBe(true);
    expect(globToRegExp("**/openapi.json").test("docs/myopenapi.json")).toBe(false);
    expect(globToRegExp("a/*.xml").test("a/b/c.xml")).toBe(false);
    expect(globToRegExp("a/**").test("a/b/c.xml")).toBe(true);
    expect(globToRegExp("a?.xml").test("ab.xml")).toBe(true);
    expect(globToRegExp("a.xml").test("aaxml")).toBe(false);
  });

  it("finds a classpath resource under any directory, a webapp path under the root, a relative path from the importer", () => {
    expect(resolveLocation("classpath:spring/c.xml", files, "app", null)).toEqual([
      "mod/src/main/resources/spring/c.xml",
      "other/spring/c.xml",
    ]);
    expect(resolveLocation("classpath*:spring/*.xml", files, "app", null)).toHaveLength(3);
    expect(resolveLocation("/WEB-INF/a.xml", files, "app", null)).toEqual(["app/WEB-INF/a.xml"]);
    expect(resolveLocation("sub/b.xml", files, "app", "app/WEB-INF/a.xml")).toEqual(["app/WEB-INF/sub/b.xml"]);
    expect(resolveLocation("../a.xml", files, "app", "app/WEB-INF/sub/b.xml")).toEqual(["app/WEB-INF/a.xml"]);
    expect(resolveLocation("/WEB-INF/*.xml", files, "app", null)).toEqual(["app/WEB-INF/a.xml"]);
  });

  it("names no file for a URL, a file: location or a placeholder", () => {
    for (const loc of ["http://x/a.xml", "file:/etc/a.xml", "classpath:${profile}/a.xml"])
      expect(resolveLocation(loc, files, "app", null)).toEqual([]);
  });
});
