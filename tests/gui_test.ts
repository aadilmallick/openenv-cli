import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  cleanupEnvFiles,
  guiTestHooks,
  importEnvFiles,
  listKeys,
  operate,
  snapshotToken,
  unsetKey,
} from "../src/commands/gui.ts";
import { Project } from "../src/project.ts";
import { Vault } from "../src/vault.ts";
import { DotenvDocument } from "../src/dotenv.ts";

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
    await assertRejects(() =>
      cleanupEnvFiles(root, [{ filepath: ".env.key", token: "0".repeat(64) }])
    );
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
    const token = await snapshotToken(".env", "A=one\n");
    await Deno.writeTextFile(root + "/.env", "A=one\n");
    const unchanged = await cleanupEnvFiles(root, [{ filepath: ".env", token }]);
    assertEquals(unchanged.removed, [".env"]);
    assertEquals(unchanged.remaining, []);
    await assertRejects(() => Deno.stat(root + "/.env"), Deno.errors.NotFound);
    await Deno.writeTextFile(root + "/.env", "A=changed\n");
    const changed = await cleanupEnvFiles(root, [{ filepath: ".env", token }]);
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
    await assertRejects(() => cleanupEnvFiles(root, [{ filepath: ".env.local", token }]));
    await assertRejects(() => cleanupEnvFiles(root, [{ filepath: "config.json", token }]));
    await assertRejects(() => cleanupEnvFiles(root, [{ filepath: ".env", token: "bad" }]));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI cleanup rejects a symlinked parent folder and keeps external plaintext", async () => {
  if (Deno.build.os === "windows") return;
  const root = await Deno.makeTempDir();
  const outside = await Deno.makeTempDir();
  try {
    await Deno.mkdir(root + "/api");
    await Deno.writeTextFile(root + "/api/.env", "A=one\n");
    await importEnvFiles(root, ["api/.env"]);
    await Deno.copyFile(root + "/api/.env.enc", outside + "/.env.enc");
    await Deno.remove(root + "/api", { recursive: true });
    await Deno.symlink(outside, root + "/api");
    await Deno.writeTextFile(outside + "/.env", "A=one\n");
    const token = await snapshotToken("api/.env", "A=one\n");
    await assertRejects(
      () => cleanupEnvFiles(root, [{ filepath: "api/.env", token }]),
      Error,
      "contains a link",
    );
    assertEquals(await Deno.readTextFile(outside + "/.env"), "A=one\n");
    assertEquals(
      (await Array.fromAsync(Deno.readDir(outside))).map((e) => e.name).filter((n) =>
        n.startsWith(".openenv-cleanup-")
      ),
      [],
    );
  } finally {
    await Deno.remove(root, { recursive: true });
    await Deno.remove(outside, { recursive: true });
  }
});

Deno.test("GUI cleanup restore never overwrites a newer live file", async () => {
  const root = await Deno.makeTempDir();
  try {
    const token = await snapshotToken(".env", "A=one\n");
    await Deno.writeTextFile(root + "/.env", "A=one\n");
    await importEnvFiles(root, [".env"]);
    await Deno.writeTextFile(root + "/.env", "A=two\n");
    guiTestHooks.afterStage = async (filepath) => {
      if (filepath === ".env") await Deno.writeTextFile(root + "/.env", "A=newer\n");
    };
    const result = await cleanupEnvFiles(root, [{ filepath: ".env", token }]);
    assertEquals(result.removed, []);
    assertEquals(result.remaining.length, 1);
    assert(result.remaining[0].reason.includes(".openenv-cleanup-"));
    assertEquals(await Deno.readTextFile(root + "/.env"), "A=newer\n");
    const staged = (await Array.fromAsync(Deno.readDir(root)))
      .map((e) => e.name)
      .filter((n) => n.startsWith(".openenv-cleanup-"));
    assertEquals(staged.length, 1);
    assertEquals(await Deno.readTextFile(root + "/" + staged[0]), "A=two\n");
  } finally {
    guiTestHooks.afterStage = undefined;
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI cleanup reports plaintext recreated during cleanup", async () => {
  const root = await Deno.makeTempDir();
  try {
    const token = await snapshotToken(".env", "A=one\n");
    await Deno.writeTextFile(root + "/.env", "A=one\n");
    await importEnvFiles(root, [".env"]);
    await Deno.writeTextFile(root + "/.env", "A=one\n");
    guiTestHooks.afterBackupRemoved = async (filepath) => {
      if (filepath === ".env") await Deno.writeTextFile(root + "/.env", "NEW=1\n");
    };
    const result = await cleanupEnvFiles(root, [{ filepath: ".env", token }]);
    assertEquals(result.removed, []);
    assertEquals(result.remaining.length, 1);
    assert(result.remaining[0].reason.includes("recreated"));
    assertEquals(await Deno.readTextFile(root + "/.env"), "NEW=1\n");
    assertEquals(
      (await Array.fromAsync(Deno.readDir(root))).map((e) => e.name).filter((n) =>
        n.startsWith(".openenv-cleanup-")
      ),
      [],
    );
  } finally {
    guiTestHooks.afterBackupRemoved = undefined;
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI recovers staged cleanup copies after a reload", async () => {
  const root = await Deno.makeTempDir();
  try {
    const token = await snapshotToken(".env", "A=one\n");
    await Deno.writeTextFile(root + "/.env", "A=one\n");
    await importEnvFiles(root, [".env"]);
    const stagedName = `.openenv-cleanup-.env-${crypto.randomUUID()}.tmp`;
    await Deno.writeTextFile(root + "/" + stagedName, "A=one\n");
    const listing = await operate(root, "");
    const staged = listing.staged ?? [];
    assertEquals(staged.length, 1);
    assertEquals(staged[0].filepath, ".env");
    assertEquals(staged[0].token, token);
    const recovered = await cleanupEnvFiles(root, [{ filepath: ".env", token }]);
    assertEquals(recovered.removed, [".env"]);
    await assertRejects(() => Deno.stat(root + "/" + stagedName), Deno.errors.NotFound);
    assertEquals((await operate(root, "")).staged, []);
    await Deno.writeTextFile(root + "/" + stagedName, "A=one\n");
    await Deno.writeTextFile(root + "/.env", "A=one\n");
    const conflict = await cleanupEnvFiles(root, [{ filepath: ".env", token }]);
    assertEquals(conflict.removed, []);
    assertEquals(conflict.remaining.length, 1);
    assert(conflict.remaining[0].reason.includes("recoverable"));
    assertEquals(await Deno.readTextFile(root + "/.env"), "A=one\n");
    assertEquals(await Deno.readTextFile(root + "/" + stagedName), "A=one\n");
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI resumes an interrupted import when the encrypted output matches", async () => {
  const root = await Deno.makeTempDir();
  try {
    await operate(root, "", ".env.local", [["X", "1"]]);
    const project = await Project.discover({ root });
    const vault = await project.vault();
    const payload = await vault.encrypt(DotenvDocument.parse("A=1\n").toString());
    await Deno.writeTextFile(root + "/.env", "A=1\n");
    await Deno.writeTextFile(root + "/.env.enc", payload);
    await Deno.chmod(root + "/.env", 0o600);
    const resumed = await importEnvFiles(root, [".env"]);
    assertEquals(resumed.imported, [".env"]);
    assertEquals(resumed.removed, [".env"]);
    await assertRejects(() => Deno.stat(root + "/.env"), Deno.errors.NotFound);
    assertEquals(await Deno.readTextFile(root + "/.env.enc"), payload);
    const config = JSON.parse(await Deno.readTextFile(root + "/openenv.json"));
    assertEquals(config.envFiles.map((f: { filepath: string }) => f.filepath), [
      ".env.local",
      ".env",
    ]);
    const other = await vault.encrypt(DotenvDocument.parse("B=other\n").toString());
    await Deno.writeTextFile(root + "/.env.production", "B=2\n");
    await Deno.writeTextFile(root + "/.env.production.enc", other);
    await assertRejects(
      () => importEnvFiles(root, [".env.production"]),
      Error,
      "An unregistered encrypted file already exists for .env.production",
    );
    assertEquals(await Deno.readTextFile(root + "/.env.production"), "B=2\n");
    assertEquals(await Deno.readTextFile(root + "/.env.production.enc"), other);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI rollback removes files created before a write failure", async () => {
  const root = await Deno.makeTempDir();
  try {
    await Deno.mkdir(root + "/api");
    await Deno.writeTextFile(root + "/.env", "A=1\n");
    await Deno.writeTextFile(root + "/api/.env", "B=2\n");
    guiTestHooks.afterCreate = (path) => {
      if (path === root + "/api/.env.enc") throw new Error("simulated output failure");
    };
    await assertRejects(
      () => importEnvFiles(root, [".env", "api/.env"]),
      Error,
      "simulated output failure",
    );
    await assertRejects(() => Deno.stat(root + "/.env.enc"), Deno.errors.NotFound);
    await assertRejects(() => Deno.stat(root + "/api/.env.enc"), Deno.errors.NotFound);
    await assertRejects(() => Deno.stat(root + "/openenv.json"), Deno.errors.NotFound);
    await assertRejects(() => Deno.stat(root + "/.openenv.key"), Deno.errors.NotFound);
    assertEquals(await Deno.readTextFile(root + "/.env"), "A=1\n");
    assertEquals(await Deno.readTextFile(root + "/api/.env"), "B=2\n");

    guiTestHooks.afterCreate = (path) => {
      if (path === root + "/openenv.json") throw new Error("simulated config failure");
    };
    await assertRejects(
      () => importEnvFiles(root, [".env", "api/.env"]),
      Error,
      "simulated config failure",
    );
    await assertRejects(() => Deno.stat(root + "/openenv.json"), Deno.errors.NotFound);
    await assertRejects(() => Deno.stat(root + "/.openenv.key"), Deno.errors.NotFound);
    await assertRejects(() => Deno.stat(root + "/.env.enc"), Deno.errors.NotFound);
    await assertRejects(() => Deno.stat(root + "/api/.env.enc"), Deno.errors.NotFound);
    assertEquals(await Deno.readTextFile(root + "/.env"), "A=1\n");
    assertEquals(await Deno.readTextFile(root + "/api/.env"), "B=2\n");

    guiTestHooks.afterCreate = undefined;
    await importEnvFiles(root, [".env"]);
    await Deno.writeTextFile(root + "/.env.local", "C=3\n");
    guiTestHooks.afterCreate = (path) => {
      if (path === root + "/.env.local.enc") throw new Error("simulated update failure");
    };
    await assertRejects(
      () => importEnvFiles(root, [".env.local"]),
      Error,
      "simulated update failure",
    );
    await assertRejects(() => Deno.stat(root + "/.env.local.enc"), Deno.errors.NotFound);
    assertEquals(await Deno.readTextFile(root + "/.env.local"), "C=3\n");
    const config = JSON.parse(await Deno.readTextFile(root + "/openenv.json"));
    assertEquals(config.envFiles.map((f: { filepath: string }) => f.filepath), [".env"]);
  } finally {
    guiTestHooks.afterCreate = undefined;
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

Deno.test("GUI replaces only approved existing keys and reports counts", async () => {
  const root = await Deno.makeTempDir();
  try {
    await operate(root, "", ".env", [["A", "one"], ["B", "two"]]);
    await assertRejects(() => operate(root, "", ".env", [["A", "new"]]), Error, "already exists");
    await assertRejects(() => operate(root, "", ".env", [["A", "new"]], ["B"]));
    const result = await operate(root, "", ".env", [["A", "new"], ["C", "three"]], ["A"]);
    assertEquals([result.added, result.replaced], [1, 1]);
    const project = await Project.discover({ root });
    const doc = await project.read(await project.file(".env"));
    assertEquals(doc.toRecord(), { A: "new", B: "two", C: "three" });
    assert(!JSON.stringify(result).includes("new"));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI lists key names only and deletes one key", async () => {
  const root = await Deno.makeTempDir();
  try {
    await operate(root, "", ".env", [["A", "secret-a"], ["B", "secret-b"]]);
    const listed = await listKeys(root, ".env");
    assertEquals(listed.keys, ["A", "B"]);
    assert(!JSON.stringify(listed).includes("secret"));
    const after = await unsetKey(root, ".env", "A");
    assertEquals(after.keys, ["B"]);
    const project = await Project.discover({ root });
    assertEquals((await project.read(await project.file(".env"))).toRecord(), { B: "secret-b" });
    await assertRejects(() => unsetKey(root, ".env", "A"), Error, "does not exist");
    await assertRejects(() => unsetKey(root, ".env", "bad-name"));
    await assertRejects(() => listKeys(root, ".env.other"));
    await assertRejects(() => listKeys(root, "../.env"));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("GUI page parses pasted .env text", async () => {
  const html = await Deno.readTextFile(new URL("../src/page.html", import.meta.url));
  const start = html.indexOf("/* parse:start */");
  const end = html.indexOf("/* parse:end */");
  assert(start > 0 && end > start);
  const parse = new Function(html.slice(start, end) + "\nreturn parseDotenvText;")() as (
    text: string,
  ) => string[][];
  const text = [
    "# comment",
    "",
    "PLAIN=value",
    "export EXPORTED = spaced",
    "INLINE=abc # trailing comment",
    'DOUBLE="a b # not a comment"',
    "SINGLE='raw \\n text'",
    'ESC="line1\\nline2"',
    'MULTI="first',
    'second"',
    "not a pair",
    "EMPTY=",
    "9BAD=x",
  ].join("\r\n");
  assertEquals(parse(text), [
    ["PLAIN", "value"],
    ["EXPORTED", "spaced"],
    ["INLINE", "abc"],
    ["DOUBLE", "a b # not a comment"],
    ["SINGLE", "raw \\n text"],
    ["ESC", "line1\nline2"],
    ["MULTI", "first\nsecond"],
    ["EMPTY", ""],
  ]);
  assertEquals(parse("API_TOKEN=abc123"), [["API_TOKEN", "abc123"]]);
});
