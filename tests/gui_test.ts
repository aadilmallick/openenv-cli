import { assert, assertEquals, assertRejects } from "@std/assert";
import { importEnvFiles, operate } from "../src/commands/gui.ts";
import { Project } from "../src/project.ts";

Deno.test("GUI creates and extends a CLI-readable nested vault without disclosing values", async () => {
  const root = await Deno.makeTempDir();
  try {
    await Deno.mkdir(root + "/api");
    const add = (key: string) => operate(root, "api", ".env", [[key, "fake-secret"]]);
    await add("TOKEN");
    await add("SECOND");
    await assertRejects(() => add("TOKEN"));
    await assertRejects(() => Deno.stat(root + "/api/.env"), Deno.errors.NotFound);
    assert(!(await Deno.readTextFile(root + "/api/.env.enc")).includes("fake-secret"));
    const listing = await operate(root, "api");
    assertEquals(listing.files, ["api/.env"]);
    assert(!JSON.stringify(listing).includes("fake-secret"));
    const project = await Project.discover({ root });
    const doc = await project.read(await project.file("api/.env"));
    assertEquals(doc.get("TOKEN"), "fake-secret");
    assertEquals(doc.get("SECOND"), "fake-secret");
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
Deno.test("GUI rejects traversal, links and plaintext collisions before initialization", async () => {
  const root = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(root + "/.env", "KEEP=1");
    await assertRejects(() => operate(root, "", ".env", [["KEY", "test"]]));
    await assertRejects(() => operate(root, ".."));
    if (Deno.build.os !== "windows") {
      await Deno.symlink(root, root + "/link");
      await assertRejects(() => operate(root, "link"));
    }
    assertEquals(await Deno.readTextFile(root + "/.env"), "KEEP=1");
    await assertRejects(() => Deno.stat(root + "/openenv.json"), Deno.errors.NotFound);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI lists only .env* files including dotfiles", async () => {
  const root = await Deno.makeTempDir();
  try {
    await Deno.mkdir(root + "/api");
    await Deno.writeTextFile(root + "/.env", "A=1");
    await Deno.writeTextFile(root + "/.env.local", "B=2");
    await Deno.writeTextFile(root + "/api/.env.production", "C=3");
    await Deno.writeTextFile(root + "/config.json", "{}");
    await Deno.writeTextFile(root + "/.env.example.enc", "{}");
    const listing = await operate(root, "");
    assertEquals(listing.found, [".env", ".env.local", "api/.env.production"]);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI bulk import encrypts several .env* files at once", async () => {
  const root = await Deno.makeTempDir();
  try {
    await Deno.mkdir(root + "/api");
    await Deno.writeTextFile(root + "/.env", "A=one\nB=two\n");
    await Deno.writeTextFile(root + "/.env.local", "C=three\n");
    await Deno.writeTextFile(root + "/api/.env.production", "D=four");
    await Deno.writeTextFile(root + "/config.json", "{}");
    const result = await importEnvFiles(root, [".env", ".env.local", "api/.env.production"]);
    assertEquals(result.imported, [".env", ".env.local", "api/.env.production"]);
    for (const path of [".env", ".env.local", "api/.env.production"]) {
      await assertRejects(() => Deno.stat(root + "/" + path), Deno.errors.NotFound);
      assert(!(await Deno.readTextFile(root + "/" + path + ".enc")).includes("one"));
    }
    assertEquals(await Deno.readTextFile(root + "/config.json"), "{}");
    const listing = await operate(root, "");
    assertEquals(listing.files, [".env", ".env.local", "api/.env.production"]);
    assertEquals(listing.found, []);
    const project = await Project.discover({ root });
    const local = await project.read(await project.file(".env.local"));
    assertEquals(local.get("C"), "three");
    const prod = await project.read(await project.file("api/.env.production"));
    assertEquals(prod.get("D"), "four");
    await assertRejects(() => importEnvFiles(root, ["config.json"]));
    await assertRejects(() => importEnvFiles(root, ["../.env"]));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI protects the key even after a wildcard gitignore negation", async () => {
  const root = await Deno.makeTempDir();
  try {
    const git = (...args: string[]) => new Deno.Command("git", { cwd: root, args }).output();
    assert((await git("init", "-q")).success);
    const rules = "/.openenv.key\n!.openenv.*";
    await Deno.writeTextFile(root + "/.gitignore", rules);
    await operate(root, "", ".env", [["TOKEN", "fixture"]]);
    assert((await git("check-ignore", "-q", "--", ".openenv.key")).success);
    assert((await Deno.readTextFile(root + "/.gitignore")).startsWith(rules + "\n"));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
