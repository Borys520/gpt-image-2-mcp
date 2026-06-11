import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertSafeOutputDir } from "../src/utils/path-guard.js";

describe("assertSafeOutputDir", () => {
  const originalFlag = process.env.GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR;

  beforeEach(() => {
    delete process.env.GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR;
  });
  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR;
    } else {
      process.env.GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR = originalFlag;
    }
  });

  it("allows safe user-writable directories", () => {
    assert.doesNotThrow(() => assertSafeOutputDir(path.join(os.homedir(), "Pictures")));
    assert.doesNotThrow(() => assertSafeOutputDir("/tmp/gpt-image-2"));
    assert.doesNotThrow(() => assertSafeOutputDir(path.join(os.homedir(), "Documents", "my-project")));
  });

  it("rejects /etc and subpaths", () => {
    assert.throws(() => assertSafeOutputDir("/etc"), /sensitive system directory/);
    assert.throws(() => assertSafeOutputDir("/etc/cron.d"), /sensitive system directory/);
  });

  it("rejects other system roots", () => {
    for (const p of ["/bin", "/sbin", "/usr/bin", "/usr/sbin", "/dev", "/proc", "/sys"]) {
      assert.throws(() => assertSafeOutputDir(p), /sensitive/);
    }
  });

  it("rejects ~/.ssh and other user-sensitive subdirs", () => {
    assert.throws(
      () => assertSafeOutputDir(path.join(os.homedir(), ".ssh")),
      /sensitive user directory/,
    );
    assert.throws(
      () => assertSafeOutputDir(path.join(os.homedir(), ".aws", "credentials")),
      /sensitive user directory/,
    );
  });

  it("rejects /private aliases of denied roots (macOS hosts /etc under /private)", (t) => {
    if (process.platform !== "darwin") return t.skip("the /private alias is a macOS-only fact");
    assert.throws(() => assertSafeOutputDir("/private/etc/foo"), /sensitive system directory/);
    assert.throws(() => assertSafeOutputDir("/private/var/root/x"), /sensitive/);
    // /tmp is not on the deny list, so its /private form must stay allowed.
    assert.doesNotThrow(() => assertSafeOutputDir("/private/tmp/gpt-image-2"));
  });

  it("is case-insensitive (macOS default volumes are case-insensitive)", () => {
    assert.throws(() => assertSafeOutputDir("/ETC/cron.d"), /sensitive system directory/);
    assert.throws(
      () => assertSafeOutputDir(path.join(os.homedir(), ".SSH")),
      /sensitive user directory/,
    );
  });

  it("resolves symlinks before checking, so a link into a denied dir is caught", (t) => {
    if (process.platform === "win32") return t.skip("symlink semantics differ on Windows");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "path-guard-test-"));
    const link = path.join(tmp, "innocent-name");
    fs.symlinkSync("/etc", link);
    try {
      assert.throws(
        () => assertSafeOutputDir(path.join(link, "cron.d")),
        /sensitive system directory/,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("can be overridden via env var", () => {
    process.env.GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR = "1";
    assert.doesNotThrow(() => assertSafeOutputDir("/etc"));
    assert.doesNotThrow(() => assertSafeOutputDir(path.join(os.homedir(), ".ssh")));
  });
});
