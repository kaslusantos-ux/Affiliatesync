const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");
test("Shopee sem De calculado na interface integral",()=>{
 const js=fs.readFileSync("public/js/app/core.js","utf8");
 assert.doesNotMatch(js,/centavosDe|valorCentavos/); assert.match(js,/dados comerciais normalizados pelo/);
 assert.doesNotMatch(js,/priceDiscountRate\/100/);
});
