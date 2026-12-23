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
