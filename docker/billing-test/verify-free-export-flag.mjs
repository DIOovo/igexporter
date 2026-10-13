// Local, disposable PostgreSQL only. No host ports, volumes or production credentials.
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { strict as assert } from "node:assert";

const container = `igexporter-free-flag-${randomUUID()}`;
const args = ["exec", "-i", container, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-At"];
const sql = (input) => execFileSync("docker", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
const parallelSql = (input) => new Promise((resolve, reject) => {
  const child = spawn("docker", args, { stdio: ["pipe", "pipe", "pipe"] });
  let error = "";
  child.stderr.on("data", (chunk) => { error += chunk; });
  child.on("error", reject);
  child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(error)));
  child.stdin.end(input);
});

try {
  execFileSync("docker", ["run", "--detach", "--name", container, "--network", "none", "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:17-alpine"], { stdio: "pipe" });
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try { sql("select 1"); ready = true; break; } catch { await new Promise((resolve) => setTimeout(resolve, 500)); }
  }
  assert(ready, "isolated PostgreSQL did not start");
  const directory = new URL("../../supabase/migrations/", import.meta.url);
  sql("create role anon; create role authenticated; create role service_role bypassrls;");
  for (const file of readdirSync(directory).filter((file) => /^\d+.*\.sql$/.test(file)).sort()) {
    sql(readFileSync(new URL(file, directory), "utf8"));
  }
  const id = randomUUID();
  await Promise.all(Array.from({ length: 16 }, () => parallelSql(`begin; set local role service_role; select ensure_billing_subject('${id}'); select pg_sleep(0.02); commit;`)));
  assert.equal(sql(`select count(*)||':'||sum(rows_total) from entitlement_grants where billing_subject_id='${id}';`), "1:100");
  sql("update site_feature_flags set enabled=false;");
  const off = randomUUID();
  await Promise.all(Array.from({ length: 16 }, () => parallelSql(`select ensure_billing_subject('${off}');`)));
  assert.equal(sql(`select count(*) from entitlement_grants where billing_subject_id='${off}';`), "0");
  assert.equal(sql(`select reserved_rows from reserve_export_rows('${off}',100,'${randomUUID()}');`), "0");
  // Hold an OFF ensure transaction while switching ON: the flag row lock serializes the decision.
  await Promise.all([
    parallelSql(`begin; select ensure_billing_subject('${off}'); select pg_sleep(0.2); commit;`),
    parallelSql("update site_feature_flags set enabled=true;"),
  ]);
  await Promise.all(Array.from({ length: 16 }, () => parallelSql(`select ensure_billing_subject('${off}');`)));
  assert.equal(sql(`select count(*)||':'||sum(rows_total) from entitlement_grants where billing_subject_id='${off}';`), "1:100");
  console.log("PASS: fresh migrations 001–018; 16 independent concurrent ON/OFF/re-enabled sessions; one lifetime grant; OFF zero reservation.");
} finally {
  // Only this script's newly created disposable container is removed.
  execFileSync("docker", ["rm", "--force", container], { stdio: "pipe" });
}
