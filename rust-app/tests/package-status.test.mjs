import test from "node:test";
import assert from "node:assert/strict";
import { installedVersionKnown, updateKind } from "../src/package-status.ts";

test("known installed version with offered update is classified as update", () => {
  assert.equal(updateKind({installed:"1.2.0",available:"1.3.0"}),"update");
});
test("Battle.net unknown version is a review, not a confirmed update", () => {
  for (const version of ["Unknown","unknown ","Bilinmiyor","Belirsiz","","—","N/A"])
    assert.equal(updateKind({installed:version,available:"2.0.0.4232"}),"review");
});
test("no usable offered version is not an update", () => {
  for (const available of [null,"","Unknown","—"])
    assert.equal(updateKind({installed:"1.0",available}),null);
  assert.equal(installedVersionKnown("0.0.1-preview"),true);
});

import {searchMatch} from "../src/package-status.ts";
test("Turkish search tolerates ASCII input and matches across fields",()=>{
 assert.ok(searchMatch("iletisim sifre","İletişim","Şifre yöneticisi"));
 assert.ok(searchMatch("IŞIK","isik"));
 assert.ok(searchMatch("  ","Tamga"));
 assert.equal(searchMatch("firefox","Google Chrome"),false);
});

import {cachedResult,lookupTTL,updateSummary} from "../src/package-status.ts";
test("lookup cache has a fixed five-minute expiry, including absence",()=>{
 const entry={time:100,value:null};
 assert.deepEqual(cachedResult(entry,"A",100+lookupTTL-1),entry);
 assert.equal(cachedResult(entry,"A",100+lookupTTL),undefined);
 assert.equal(cachedResult(entry,"A",99),undefined);
});
test("cache requires valid exact IDs and does not accept errors",()=>{
 const entry={time:100,value:{name:"App",id:"Vendor.App",installed:"1",available:null,source:"winget"}};
 assert.deepEqual(cachedResult(entry,"vendor.app",101),entry);
 assert.equal(cachedResult(entry,"Vendor.AppBeta",101),undefined);
 for(const item of [null,{time:100,error:"offline"},{time:100,value:{}},false])
  assert.equal(cachedResult(item,"A",101),undefined);
});
test("unknown versions are explicitly labelled",()=>{
 assert.equal(updateSummary(0,1),"1 sürüm belirsiz");
 assert.equal(updateSummary(2,1),"2 güncelleme · 1 sürüm belirsiz");
 assert.equal(updateSummary(0,0),"0 güncelleme");
});
