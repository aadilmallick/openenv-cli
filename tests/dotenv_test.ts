import { assert, assertEquals, assertFalse, assertThrows } from "@std/assert";
import { DotenvDocument, formatDotenvValue, isValidKey } from "../src/dotenv.ts";

Deno.test("parses basic pairs, comments, and inline comments", () => {
  const doc = DotenvDocument.parse(
    [
      "# leading comment",
      "",
      "A=1",
      "B = two ",
      "C=three # trailing comment",
      "D=four#not-a-comment",
      "   export E = 5",
    ].join("\n"),
  );
  assertEquals(doc.toRecord(), {
    A: "1",
    B: "two",
    C: "three",
    D: "four#not-a-comment",
    E: "5",
  });
});

Deno.test("parses single and double quoted values with escapes", () => {
  const doc = DotenvDocument.parse(
    ['A="hello world"', 'B="line1\\nline2"', 'C="quote \\" inside"', "D='literal \\n stays'"].join(
      "\n",
    ),
  );
  assertEquals(doc.get("A"), "hello world");
  assertEquals(doc.get("B"), "line1\nline2");
  assertEquals(doc.get("C"), 'quote " inside');
  assertEquals(doc.get("D"), "literal \\n stays");
});

Deno.test("multi-line double quoted values span lines and keep line ranges", () => {
  const text = ['A="one', "two", 'three"', "B=2"].join("\n");
  const doc = DotenvDocument.parse(text);
  assertEquals(doc.get("A"), "one\ntwo\nthree");
  assertEquals(doc.get("B"), "2");
  const entryA = doc.entries().find((entry) => entry.key === "A");
  assertEquals(entryA?.line, 0);
  assertEquals(entryA?.endLine, 2);
});

Deno.test("empty values are preserved and round-trip", () => {
  const doc = DotenvDocument.parse('EMPTY=\nQUOTED_EMPTY=""\n');
  assertEquals(doc.get("EMPTY"), "");
  assertEquals(doc.get("QUOTED_EMPTY"), "");
  const again = DotenvDocument.parse(doc.toString());
  assertEquals(again.get("EMPTY"), "");
  assertEquals(again.get("QUOTED_EMPTY"), "");
});

Deno.test("sets a new key without disturbing comments or ordering", () => {
  const doc = DotenvDocument.parse("# keep me\nA=1\n\n# trailing\n");
  doc.set("B", "2");
  assertEquals(doc.toString(), "# keep me\nA=1\n\n# trailing\nB=2\n");
});

Deno.test("updates an existing key in place and keeps export prefix", () => {
  const doc = DotenvDocument.parse("A=1\nexport B=old\nC=3\n");
  doc.set("B", "new");
  assertEquals(doc.toString(), "A=1\nexport B=new\nC=3\n");
});

Deno.test("duplicate keys collapse to a single definition on set", () => {
  const doc = DotenvDocument.parse("A=1\nB=2\nA=3\nC=4\n");
  doc.set("A", "9");
  assertEquals(doc.toString(), "A=9\nB=2\nC=4\n");
  assertEquals(doc.keys(), ["A", "B", "C"]);
});

Deno.test("delete removes the key and any duplicates", () => {
  const doc = DotenvDocument.parse("A=1\nB=2\nA=3\n# comment\n");
  assert(doc.delete("A"));
  assertFalse(doc.delete("A"));
  assertEquals(doc.toString(), "B=2\n# comment\n");
});

Deno.test("values that need quoting are quoted on write", () => {
  const doc = DotenvDocument.parse("");
  doc.set("SPACED", "hello world");
  doc.set("HASH", "a#b");
  doc.set("NEWLINE", "a\nb");
  doc.set("EMPTY", "");
  doc.set("SIMPLE", "abc-123_./");
  const reparsed = DotenvDocument.parse(doc.toString());
  assertEquals(reparsed.toRecord(), {
    SPACED: "hello world",
    HASH: "a#b",
    NEWLINE: "a\nb",
    EMPTY: "",
    SIMPLE: "abc-123_./",
  });
  assert(doc.toString().includes('NEWLINE="a\\nb"'));
  assert(doc.toString().includes("SIMPLE=abc-123_./"));
});

Deno.test("formatDotenvValue quotes only when needed", () => {
  assertEquals(formatDotenvValue("abc"), "abc");
  assertEquals(formatDotenvValue(""), '""');
  assertEquals(formatDotenvValue("a b"), '"a b"');
  assertEquals(formatDotenvValue('say "hi"'), '"say \\"hi\\""');
});

Deno.test("validates key names", () => {
  assert(isValidKey("A"));
  assert(isValidKey("_A1"));
  assert(isValidKey("DB.HOST"));
  assertFalse(isValidKey("1A"));
  assertFalse(isValidKey("A-B"));
  assertFalse(isValidKey("A B"));
  assertThrows(() => DotenvDocument.parse("").set("bad-key", "x"));
});

Deno.test("fromRecord builds a document in insertion order", () => {
  const doc = DotenvDocument.fromRecord({ A: "1", B: "2" });
  assertEquals(doc.keys(), ["A", "B"]);
  assertEquals(doc.toRecord(), { A: "1", B: "2" });
});

Deno.test("ignores malformed lines but keeps them on round-trip", () => {
  const text = "NOT A PAIR\nA=1\n";
  const doc = DotenvDocument.parse(text);
  assertEquals(doc.toRecord(), { A: "1" });
  assertEquals(doc.toString(), text);
});
