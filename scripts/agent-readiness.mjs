// Hotel Central POS Agent V1 — read-only repository audit.
// Never invokes Wrangler, remote Cloudflare APIs or any deployment workflow.
import fs from "node:fs";

const read=(path)=>fs.readFileSync(path,"utf8");
const config=JSON.parse(read("wrangler.jsonc"));
const pkg=JSON.parse(read("package.json"));
const expected={
  worker:"hotel-central-pos-university",
  binding:"DB",
  dbName:"hotel-central-pos-db",
  dbId:"387ccbd0-087e-4714-b3da-d1e58783cee5",
};
const errors=[];
const warnings=[];
const assert=(condition,message)=>{if(!condition)errors.push(message);};
assert(config.name===expected.worker,"Unexpected Worker name in wrangler.jsonc");
assert(config.d1_databases?.length===1,"Expected exactly one D1 binding");
const d1=config.d1_databases?.[0]||{};
assert(d1.binding===expected.binding && d1.database_name===expected.dbName && d1.database_id===expected.dbId,"Unapproved or unexpected Production D1 binding");
assert(read("vite.config.ts").includes(expected.dbId),"vite.config.ts D1 ID differs from approved baseline");
assert(read("scripts/normalize-cloudflare-d1.mjs").includes(expected.dbId),"D1 normalization script differs from approved baseline");
assert(read("AGENTS.md").includes("FoodBiz POS Student V1"),"AGENTS.md must prohibit cross-project changes");
assert(read("AGENTS.md").includes("explicit release approval"),"AGENTS.md must require explicit production approval");
assert(pkg.packageManager==="pnpm@11.25.0","Package manager drift");
assert(pkg.engines?.node?.includes("22"),"Unexpected Node runtime");
assert(!/\b(?:wrangler|npx)\s+(?:deploy|d1\s+(?:migrations\s+apply|execute))/i.test(pkg.scripts?.build??""),"Build script must not deploy or run remote D1");
const workflow=read(".github/workflows/hotel-pos-agent-validate.yml");
assert(workflow.includes('branches: ["agent/hotel-central-pos-v1-20261201"]'),"Agent workflow must target isolated branch only");
assert(workflow.includes("contents: read"),"Agent workflow must have read-only GitHub permissions");
assert(!/CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID|wrangler deploy|--remote/i.test(workflow),"Agent validation workflow must have no Cloudflare secrets, remote D1 or deploy access");
for(const file of [".github/workflows/cloudflare-deploy.yml",".github/workflows/prepare-cloudflare.yml"]){
  if(fs.existsSync(file) && read(file).includes("bf87916e-6755-4a4b-8916-ad7a709c573b"))
    warnings.push(file+" still references the OLD D1 UUID: do not execute");
}
for(const file of ["scripts/attach-spa-assets.mjs","tests/static-spa-build.test.mjs"]){
  if(fs.existsSync(file) && read(file).includes("bf87916e-6755-4a4b-8916-ad7a709c573b"))
    warnings.push(file+" contains an outdated D1 ID; quarantine the legacy static SPA path until separately reviewed");
}
if(fs.existsSync(".github/workflows/production-smoke.yml") && read(".github/workflows/production-smoke.yml").includes("markparametbubchaiya.workers.dev"))
  warnings.push("production-smoke.yml points to a historical Worker subdomain");
console.log("Agent source:",process.env.GITHUB_REF_NAME||"local checkout");
console.log("Worker:",config.name,"D1:",d1.database_name);
console.log("Project boundary: only Hotel Central POS");
for(const warning of warnings)console.warn("WARNING:",warning);
if(errors.length){
  for(const error of errors)console.error("FAIL:",error);
  process.exit(1);
}
console.log("PASS: Agent development branch baseline, scope and non-production workflow safety checks");
