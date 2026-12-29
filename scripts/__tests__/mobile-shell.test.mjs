import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file) => readFileSync(path.join(repoRoot, file), "utf8");

const ALLOWED = ["READ_HEART_RATE", "READ_SLEEP", "READ_STEPS"];

// The health permissions a manifest names, split by whether the merger keeps
// or removes each.
const healthPermissions = (xml) => {
  const kept = [];
  const removed = [];
  for (const [tag, name] of xml.matchAll(
    /<uses-permission\s[^>]*?android\.permission\.health\.([A-Z0-9_]+)"[^>]*>/g
  )) {
    (tag.includes('tools:node="remove"') ? removed : kept).push(name);
  }
  return { kept: kept.sort(), removed };
};

describe("the Android shell", () => {
  // Read inside each test that needs it, so a missing manifest fails those
  // tests and not the whole file.
  const manifest = () => read("mobile/android/app/src/main/AndroidManifest.xml");

  test("asks to read steps, heart rate and sleep, and nothing else", () => {
    const { kept, removed } = healthPermissions(manifest());
    expect(kept).toEqual(ALLOWED);
    expect(removed).toContain("WRITE_STEPS");
    expect(removed).toContain("READ_EXERCISE");
  });

  test("asks for approximate location, never precise or background", () => {
    const asked = [...manifest().matchAll(/android\.permission\.(ACCESS_[A-Z_]*LOCATION)"/g)];
    expect(asked.map(([, name]) => name)).toEqual(["ACCESS_COARSE_LOCATION"]);
  });

  test("keeps the signed-in session out of device backups", () => {
    expect(manifest()).toContain('android:allowBackup="false"');
  });

  test("loads only the live site, with bridge logging off", () => {
    const config = JSON.parse(read("mobile/capacitor.config.json"));
    expect(config.server).toEqual({ url: "https://ai-workout-o7w6.onrender.com" });
    // Capacitor logs each plugin result to the console, which Sentry records.
    expect(config.loggingBehavior).toBe("none");
  });

  test("removes every other permission the installed plugin declares", () => {
    const declared = healthPermissions(
      read("node_modules/@capgo/capacitor-health/android/src/main/AndroidManifest.xml")
    ).kept;
    const { removed } = healthPermissions(manifest());
    expect(declared.length).toBeGreaterThan(ALLOWED.length);
    expect(declared.filter((name) => !ALLOWED.includes(name) && !removed.includes(name))).toEqual(
      []
    );
  });

  test("the site and the shell use the same bridge and plugin versions", () => {
    const client = JSON.parse(read("client/package.json")).dependencies;
    const mobile = JSON.parse(read("mobile/package.json")).dependencies;
    for (const name of ["@capacitor/core", "@capgo/capacitor-health"]) {
      expect(client[name]).toBe(mobile[name]);
    }
  });

  test("the detector tells a removed permission from a kept one", () => {
    const xml =
      '<uses-permission android:name="android.permission.health.READ_STEPS" />' +
      '<uses-permission android:name="android.permission.health.WRITE_STEPS" tools:node="remove" />';
    expect(healthPermissions(xml)).toEqual({ kept: ["READ_STEPS"], removed: ["WRITE_STEPS"] });
  });
});
