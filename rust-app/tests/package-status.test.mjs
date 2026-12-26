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

import {readSnapshot,inventoryTTL} from "../src/package-status.ts";
const ids=new Map([["App","Vendor.App"],["Other","Vendor.Other"]]);
const snapshot={time:100,key:"v1",winget:"1",uac:true,reboot:null,reasons:[],
 packages:[{id:"Vendor.App",name:"App",installed:"1",available:"2",source:"winget"}],absent:["Other"]};
test("inventory expires one hour after the scan, not the last read",()=>{
 const raw=JSON.stringify(snapshot);
 assert.deepEqual(readSnapshot(raw,"v1",100+inventoryTTL-1,ids),snapshot);
 assert.equal(readSnapshot(raw,"v1",100+3600000,ids),undefined);
 assert.equal(readSnapshot(raw,"v1",99,ids),undefined);
 assert.equal(readSnapshot(raw,"v2",100,ids),undefined);
});
test("reject damaged, empty or conflicting inventories",()=>{
 for(const patch of [{absent:["App"]},{absent:["Unlisted"]},{packages:[{}]},{winget:""},{packages:[],absent:[]}]){
  assert.equal(readSnapshot(JSON.stringify({...snapshot,...patch}),"v1",100,ids),undefined);
 }
 assert.equal(readSnapshot("{","v1",100,ids),undefined);
});
test("missing results stay unknown in partial snapshots",()=>{
 const partial=readSnapshot(JSON.stringify({...snapshot,absent:[]}),"v1",101,ids);
 assert.deepEqual(partial.absent,[]);
 assert.equal(partial.packages[0].available,"2");
});

import {hiddenVersion} from "../src/package-status.ts";
test("hidden versions never suppress the next offer or a different package",()=>{
 const hidden=new Map([["vendor.app","2"]]);
 const p=snapshot.packages[0];
 assert.equal(hiddenVersion(p,hidden),true);
 assert.equal(hiddenVersion({...p,installed:"Unknown"},hidden),true);
 assert.equal(hiddenVersion({...p,available:"3"},hidden),false);
 assert.equal(hiddenVersion({...p,id:"Vendor.Other"},hidden),false);
});

import {terminalTone} from "../src/terminal.ts";
test("WinGet terminal distinguishes command, progress, exit code and summary",()=>{
 for(const [line,tone] of [
  ["> winget uninstall --id 7zip.7zip --exact --source winget --disable-interactivity","command"],
  ["Found 7-Zip 26.06 (x64 edition) [7zip.7zip]","info"],
  ["Starting package uninstall...","progress"],["Successfully uninstalled","success"],
  ["Çıkış kodu: 0","success"],["✓ 7-Zip · Kaldırıldı","success"],
  ["%48 indiriliyor","progress"],["Çıkış kodu: -17","error"],["Exit code: 0x80070005","error"],
  ["! İşlem doğrulanamadı","error"],["1 işlem başlatılmadı.","warning"],["Uyarı: test","warning"],
  ["Package installation failed","error"],["7-Zip","normal"]
 ])assert.equal(terminalTone(line),tone,line);
});
