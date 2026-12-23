import { assert, assertEquals, assertRejects } from "@std/assert";
import { cleanupEnvFiles, importEnvFiles, operate } from "../src/commands/gui.ts";
import { Project } from "../src/project.ts";
import { Vault } from "../src/vault.ts";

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

Deno.test("GUI lists all .env* glob names and skips hard links and symlinks", async () => {
  const root = await Deno.makeTempDir();
  try {
    await Deno.mkdir(root + "/api");
    await Deno.writeTextFile(root + "/.env", "A=1");
    await Deno.writeTextFile(root + "/.env.local", "B=2");
    await Deno.writeTextFile(root + "/.env-development", "C=3");
    await Deno.writeTextFile(root + "/.envrc", "D=4");
    await Deno.writeTextFile(root + "/api/.env.production", "E=5");
    await Deno.writeTextFile(root + "/config.json", "{}");
    await Deno.writeTextFile(root + "/.env.example.enc", "{}");
    if (Deno.build.os !== "windows") {
      await Deno.writeTextFile(root + "/notes.txt", "x");
      await Deno.link(root + "/notes.txt", root + "/.env.hard");
      await Deno.symlink(root + "/.env.local", root + "/.env.sym");
      await Deno.writeTextFile(root + "/.env.bad ", "F=7\n");
      await Deno.mkdir(root + "/odd ");
      await Deno.writeTextFile(root + "/odd /.env", "G=8\n");
    }
    const listing = await operate(root, "");
    assertEquals(listing.found, [
      ".env",
      ".env-development",
      ".env.local",
      ".envrc",
      "api/.env.production",
    ]);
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
    await Deno.writeTextFile(root + "/.env-development", "E=five\n");
    await Deno.writeTextFile(root + "/.envrc", "F=six\n");
    await Deno.writeTextFile(root + "/api/.env.production", "D=four");
    await Deno.writeTextFile(root + "/config.json", "{}");
    const selected = [
      ".env",
      ".env.local",
      "api/.env.production",
      ".env-development",
      ".envrc",
    ];
    const result = await importEnvFiles(root, selected);
    assertEquals(result.imported, selected);
    assertEquals(result.committed, selected);
    assertEquals(result.removed, selected);
    assertEquals(result.remaining, []);
    for (const path of selected) {
      await assertRejects(() => Deno.stat(root + "/" + path), Deno.errors.NotFound);
      const envelope = JSON.parse(await Deno.readTextFile(root + "/" + path + ".enc"));
      assert(Vault.isEnvelope(JSON.stringify(envelope)));
      assertEquals(envelope.openenv, 1);
      assertEquals(envelope.alg, "AES-GCM");
      assertEquals(envelope.kdf, "PBKDF2-SHA256");
      assert(typeof envelope.salt === "string" && envelope.salt.length > 0);
      assert(typeof envelope.iv === "string" && envelope.iv.length > 0);
      assert(typeof envelope.ciphertext === "string" && envelope.ciphertext.length > 0);
    }
    assertEquals(await Deno.readTextFile(root + "/config.json"), "{}");
    const listing = await operate(root, "");
    assertEquals(listing.files, selected);
    assertEquals(listing.found, []);
    const project = await Project.discover({ root });
    const rootEnv = await project.read(await project.file(".env"));
    assertEquals(rootEnv.get("A"), "one");
    assertEquals(rootEnv.get("B"), "two");
    const local = await project.read(await project.file(".env.local"));
    assertEquals(local.get("C"), "three");
    const prod = await project.read(await project.file("api/.env.production"));
    assertEquals(prod.get("D"), "four");
    const dev = await project.read(await project.file(".env-development"));
    assertEquals(dev.get("E"), "five");
    const rc = await project.read(await project.file(".envrc"));
    assertEquals(rc.get("F"), "six");
    await assertRejects(() => importEnvFiles(root, ["config.json"]));
    await assertRejects(() => importEnvFiles(root, ["../.env"]));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI rejects the vault key and encrypted paths as import sources", async () => {
  const root = await Deno.makeTempDir();
  try {
    await operate(root, "", ".env", [["TOKEN", "fixture"]]);
    const configPath = root + "/openenv.json";
    const config = JSON.parse(await Deno.readTextFile(configPath));
    config.secrets.keySource = "keyfile";
    config.secrets.keyFile = ".env.key";
    config.envFiles.push({
      filepath: ".env.production",
      sensitive: true,
      encryptedPath: ".env.payload",
    });
    await Deno.writeTextFile(configPath, JSON.stringify(config, null, 2) + "\n");
    await Deno.rename(root + "/.openenv.key", root + "/.env.key");
    const keyText = await Deno.readTextFile(root + "/.env.key");
    await Deno.writeTextFile(root + "/.env.payload", "{}");
    const listing = await operate(root, "");
    assert(listing.found !== undefined);
    assert(!listing.found.includes(".env.key"));
    assert(!listing.found.includes(".env.payload"));
    await assertRejects(() => importEnvFiles(root, [".env.key"]));
    await assertRejects(() => importEnvFiles(root, [".env.payload"]));
    assertEquals(await Deno.readTextFile(root + "/.env.key"), keyText);
    assertEquals(await Deno.readTextFile(root + "/.env.payload"), "{}");
    await assertRejects(() => cleanupEnvFiles(root, [".env.key"]));
    assertEquals(await Deno.readTextFile(root + "/.env.key"), keyText);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI rejects an import target reserved by another registration", async () => {
  const root = await Deno.makeTempDir();
  try {
    await operate(root, "", ".env.production", [["TOKEN", "fixture"]]);
    const configPath = root + "/openenv.json";
    const config = JSON.parse(await Deno.readTextFile(configPath));
    config.envFiles[0].encryptedPath = ".env.local.enc";
    await Deno.writeTextFile(configPath, JSON.stringify(config, null, 2) + "\n");
    await Deno.remove(root + "/.env.production.enc");
    await Deno.writeTextFile(root + "/.env.local", "LOCAL=1");
    await assertRejects(() => importEnvFiles(root, [".env.local"]));
    assertEquals(await Deno.readTextFile(root + "/.env.local"), "LOCAL=1");
    await assertRejects(() => Deno.stat(root + "/.env.local.enc"), Deno.errors.NotFound);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI omits registered files from selection and keeps their plaintext for cleanup", async () => {
  const root = await Deno.makeTempDir();
  try {
    await Deno.mkdir(root + "/api");
    await Deno.writeTextFile(root + "/.env", "A=1");
    await Deno.writeTextFile(root + "/api/.env", "B=2");
    await importEnvFiles(root, [".env"]);
    await Deno.writeTextFile(root + "/.env", "A=1");
    const listing = await operate(root, "");
    assertEquals(listing.found, ["api/.env"]);
    assertEquals(listing.files, [".env"]);
    await assertRejects(() => importEnvFiles(root, [".env"]));
    const saved = await importEnvFiles(root, ["api/.env"]);
    assertEquals(saved.imported, ["api/.env"]);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI rolls back outputs and keeps plaintext if saving config fails", async () => {
  if (Deno.build.os === "windows") return;
  const root = await Deno.makeTempDir();
  try {
    await operate(root, "", ".env", [["TOKEN", "fixture"]]);
    await Deno.mkdir(root + "/api");
    await Deno.writeTextFile(root + "/api/.env", "API=one\n");
    await Deno.chmod(root, 0o555);
    try {
      await assertRejects(() => importEnvFiles(root, ["api/.env"]));
    } finally {
      await Deno.chmod(root, 0o755);
    }
    assertEquals(await Deno.readTextFile(root + "/api/.env"), "API=one\n");
    await assertRejects(() => Deno.stat(root + "/api/.env.enc"), Deno.errors.NotFound);
    const config = JSON.parse(await Deno.readTextFile(root + "/openenv.json"));
    assertEquals(config.envFiles.map((f: { filepath: string }) => f.filepath), [".env"]);
    const retry = await importEnvFiles(root, ["api/.env"]);
    assertEquals(retry.imported, ["api/.env"]);
  } finally {
    await Deno.chmod(root, 0o755).catch(() => {});
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI removes a newly created key when the first import fails", async () => {
  if (Deno.build.os === "windows") return;
  const root = await Deno.makeTempDir();
  try {
    await Deno.mkdir(root + "/api");
    await Deno.writeTextFile(root + "/.env", "ROOT=1\n");
    await Deno.writeTextFile(root + "/api/.env", "API=2\n");
    await Deno.chmod(root + "/api", 0o555);
    try {
      await assertRejects(() => importEnvFiles(root, [".env", "api/.env"]));
    } finally {
      await Deno.chmod(root + "/api", 0o755);
    }
    await assertRejects(() => Deno.stat(root + "/.openenv.key"), Deno.errors.NotFound);
    await assertRejects(() => Deno.stat(root + "/.env.enc"), Deno.errors.NotFound);
    await assertRejects(() => Deno.stat(root + "/openenv.json"), Deno.errors.NotFound);
    assertEquals(await Deno.readTextFile(root + "/.env"), "ROOT=1\n");
    assertEquals(await Deno.readTextFile(root + "/api/.env"), "API=2\n");
    const retry = await importEnvFiles(root, [".env", "api/.env"]);
    assertEquals(retry.imported, [".env", "api/.env"]);
  } finally {
    await Deno.chmod(root + "/api", 0o755).catch(() => {});
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI cleanup retry removes unchanged plaintext and preserves edits", async () => {
  const root = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(root + "/.env", "A=one\n");
    const imported = await importEnvFiles(root, [".env"]);
    assertEquals(imported.remaining, []);
    await Deno.writeTextFile(root + "/.env", "A=one\n");
    const unchanged = await cleanupEnvFiles(root, [".env"]);
    assertEquals(unchanged.removed, [".env"]);
    assertEquals(unchanged.remaining, []);
    await assertRejects(() => Deno.stat(root + "/.env"), Deno.errors.NotFound);
    await Deno.writeTextFile(root + "/.env", "A=changed\n");
    const changed = await cleanupEnvFiles(root, [".env"]);
    assertEquals(changed.removed, []);
    assertEquals(changed.remaining.length, 1);
    assertEquals(changed.remaining[0].filepath, ".env");
    assertEquals(await Deno.readTextFile(root + "/.env"), "A=changed\n");
    assertEquals(
      (await Array.fromAsync(Deno.readDir(root))).map((e) => e.name).filter((n) =>
        n.startsWith(".openenv-cleanup-")
      ),
      [],
    );
    await Deno.writeTextFile(root + "/.env.local", "B=2\n");
    await assertRejects(() => cleanupEnvFiles(root, [".env.local"]));
    await assertRejects(() => cleanupEnvFiles(root, ["config.json"]));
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
