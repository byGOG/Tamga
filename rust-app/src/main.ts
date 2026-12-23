import { invoke } from "@tauri-apps/api/core";
import "./style.css";
import { logoPaths } from "./generated/logo-paths";
import { installedVersionKnown, updateKind } from "./package-status";

type Entry = { Name:string; Description:string; Category:string; Initial:string; Color:string; Id?:string|null; Action?:string|null; Url?:string|null; InstallArguments:string[]; AdditionalPackages:{Name:string;Id:string}[] };
type Catalog = { SchemaVersion:number; UpdatedAt:string; Categories:{Name:string; Display:string}[]; Applications:Entry[]; OfficialWebsites:Record<string,string> };
type Operation = "install"|"upgrade"|"uninstall"|"download";
type Plan = {name:string;args:string[]};
type ReadResult = {success:boolean;code:number|null;stdout:string;stderr:string};
type Package = {name:string;id:string;installed:string;available:string|null;source:string|null};
type Inventory = {winget_version:string|null;packages:Package[];complete:boolean;error:string|null;reboot_pending:boolean|null;reboot_reasons:string[];uac_enabled:boolean|null};
type State = "installed"|"update"|"review"|"missing"|"unknown"|"web"|"script";
const labels:Record<State,string> = {installed:"KURULU",update:"GÜNCELLEME",review:"SÜRÜM BELİRSİZ",missing:"KURULU DEĞİL",unknown:"BELİRSİZ",web:"WEB",script:"POWERSHELL"};
function el<K extends keyof HTMLElementTagNameMap>(tag:K,text="",cls="") { const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node; }
function button(text:string,title:string,fn:()=>void,cls=""){const b=el("button",text,cls);b.title=title;b.setAttribute("aria-label",title);b.onclick=fn;return b;}
const root=document.querySelector<HTMLDivElement>("#app")!;
let catalog:Catalog|null=null, inventory:Inventory|null=null, scanning=false, category="", updatesView=false;
let selected=new Set<string>();
let packageMap=new Map<string,Package>();
let detailSequence=0, updateFilter:"all"|"update"|"review"="all";
let lastScan:string|null=null;
const isPackage=(a:Entry)=>Boolean(a.Id)&&(!a.Action||a.Action==="Winget");
const record=(a:Entry)=>a.Id?packageMap.get(a.Id.toLowerCase()):undefined;
const state=(a:Entry):State=>{
 const p=record(a);
 return !isPackage(a)?(a.Action==="PowerShell"?"script":"web"):p?updateKind(p)??"installed":inventory?.complete?"missing":"unknown";
};
const updateCounts=()=>({confirmed:inventory?.packages.filter(p=>updateKind(p)==="update").length??0,review:inventory?.packages.filter(p=>updateKind(p)==="review").length??0});
const versionLabel=(value:string|null|undefined)=>installedVersionKnown(value)?value!:"Bilinmiyor";
const updateText=()=>{const n=updateCounts();return n.confirmed+" güncelleme"+(n.review?" · "+n.review+" kontrol":"");};
const source=(a:Entry)=>a.InstallArguments?.includes("msstore")?"Microsoft Store":"WinGet";
const website=(a:Entry)=>!!(a.Url||catalog?.OfficialWebsites[a.Name]);

const shell=el("div","","shell");root.append(shell);
const sidebar=el("aside","","sidebar");const brand=el("div","","brand");const brandImg=el("img");brandImg.src="/brand-logos/tamga.png";brandImg.alt="";
const brandText=el("div");brandText.append(el("strong","Tamga"),el("p","Uygulama merkezi","muted"));brand.append(brandImg,brandText);
const nav=el("nav");nav.setAttribute("aria-label","Kategoriler");
const sideTools=el("div","","side-tools");
sidebar.append(brand,el("p","KATEGORİLER","side-label"),nav,sideTools);
const workspace=el("main","","workspace");shell.append(sidebar,workspace);
const top=el("header","","top");const heading=el("h1","Paket merkezi");const search=el("input");search.type="search";search.placeholder="Uygulama veya paket kimliği ara…";search.setAttribute("aria-label","Uygulama ara");
const topLine=el("div","","top-line");topLine.append(heading,search);
const stats=el("div","","stats");const catalogStat=el("span","Katalog yükleniyor…","pill");const installedStat=el("span","Tarama bekleniyor","pill");const updateStat=el("span","Güncellemeler —","pill");const rebootStat=button("","Yeniden başlatma kaydı ayrıntıları",showReboot,"pill");rebootStat.hidden=true;
stats.append(catalogStat,installedStat,updateStat,rebootStat);top.append(topLine,stats);
const sectionHeading=el("div","","section-heading");const categoryTitle=el("h2","Tüm uygulamalar");const help=button("F1","Klavye yardımı",showHelp);const status=el("span","","muted");sectionHeading.append(categoryTitle,status,help);
const notice=el("p","Önizleme: kurulum, güncelleme ve kaldırma yalnızca planlanır; paket değişikliği yapılmaz.","notice");
const scanNote=el("p","WinGet taraması bekleniyor…","scan-note");scanNote.setAttribute("role","status");
const grid=el("section","","cards");grid.setAttribute("aria-label","Uygulama listesi");
const actions=el("footer","","actions");const total=el("span","Henüz uygulama seçilmedi","count");const opSelect=el("select");opSelect.setAttribute("aria-label","Paket işlemi");
for(const [value,label] of [["install","Kurulum"],["upgrade","Güncelleme"],["uninstall","Kaldırma"],["download","Önbelleğe indir"]]){const o=el("option",label);o.value=value;opSelect.append(o);}
const clear=button("Temizle","Seçimi temizle",()=>{selected.clear();render();});
const all=button("Görünenleri seç","Görünen uygun paketleri seç",()=>{for(const a of visibleEntries())if(isPackage(a))selected.add(a.Name);render();});
const cache=button("Önbellek","Yerel paket önbelleğini aç",()=>openTool("cache"));
const preview=button("İşlem planı →","Seçilen paketlerin işlem planını göster",()=>showPlan([...selected],opSelect.value as Operation),"primary");
actions.append(total,opSelect,clear,all,cache,preview);
workspace.append(top,notice,sectionHeading,scanNote,grid,actions);
const popup=el("dialog","","popup");const popupTitle=el("h2");const popupBody=el("div","","popup-body");popupTitle.id="popup-title";popup.setAttribute("aria-labelledby","popup-title");
const popupHead=el("div","","popup-head");popupHead.append(popupTitle,button("×","Kapat",()=>popup.close(),"icon-button"));popup.append(popupHead,popupBody);root.append(popup);
const drawer=el("dialog","","drawer");const drawerTitle=el("h2","Uygulama ayrıntıları");drawerTitle.id="drawer-title";drawer.setAttribute("aria-labelledby","drawer-title");
const drawerHead=el("div","","popup-head");drawerHead.append(drawerTitle,button("×","Ayrıntıları kapat",()=>drawer.close(),"icon-button"));
const drawerBody=el("div","","drawer-body");const drawerFooter=el("footer","","drawer-footer");drawer.append(drawerHead,drawerBody,drawerFooter);root.append(drawer);
drawer.addEventListener("close",()=>{detailSequence++;});
function openPopup(title:string,...nodes:Node[]){popup.classList.remove("system-dialog");popupTitle.textContent=title;popupBody.replaceChildren(...nodes);if(!popup.open)popup.showModal();}
function systemPopup(title:string,...nodes:Node[]){openPopup(title,...nodes);popup.classList.add("system-dialog");}
function panelHero(icon:string,title:string,description:string,tone="blue"){
 const hero=el("div","","panel-hero "+tone);
 const mark=el("span",icon,"panel-mark");mark.setAttribute("aria-hidden","true");
 const copy=el("div");copy.append(el("h3",title),el("p",description));hero.append(mark,copy);return hero;
}
function metric(label:string,value:string,detail?:string,tone=""){
 const tile=el("div","","metric "+tone);tile.append(el("span",label,"metric-label"),el("strong",value,"metric-value"));if(detail)tile.append(el("small",detail,"muted"));return tile;
}
function metrics(...tiles:HTMLElement[]){const group=el("div","","metric-grid");group.append(...tiles);return group;}
function statusLine(title:string,detail:string,status:string,tone="neutral"){
 const row=el("div","","status-line");const copy=el("div","","status-copy");copy.append(el("strong",title),el("small",detail,"muted"));row.append(copy,el("span",status,"status-chip "+tone));return row;
}
function panelActions(...buttons:HTMLButtonElement[]){const footer=el("div","","panel-actions");footer.append(...buttons);return footer;}
function refreshFromPopup(){popup.close();void scan();}
function statusList(...rows:HTMLElement[]){const list=el("div","","status-list");list.append(...rows);return list;}
function diagnostics(text:string){return el("p",text,"panel-note");}

function showHelp(){openPopup("Klavye kısayolları",el("p","F1 — Yardım"),el("p","F5 — WinGet taramasını yenile"),el("p","Ctrl+F — Arama"),el("p","Esc — Ayrıntıları veya önizlemeyi kapat"));}
function showError(e:unknown){scanNote.textContent=String(e);}
async function openTool(target:"defender"|"uac"|"cache"|"winget"){try{await invoke("open_system_tool",{target});}catch(e){showError(e);}}
async function openSite(a:Entry){try{await invoke("open_website",{name:a.Name});}catch(e){showError(e);}}
async function launch(a:Entry){try{await invoke("launch_application",{name:a.Name});}catch(e){showError(e);}}
function showReboot(){
 const reasons=inventory?.reboot_reasons??[];
 systemPopup("Windows yeniden başlatma kayıtları",
  panelHero("↻",inventory?.reboot_pending===true?"Windows yeniden başlatma işareti":"Dosya işlemi kaydı", "Yeniden başlatma bilgisi uygulama güncellemelerinden bağımsızdır.","amber"),
  statusList(...reasons.map(reason=>statusLine("Kayıt defteri sinyali",reason,"Kayıt var","amber"))),
  diagnostics("Tamga kayıtları değiştirmez. Eski kayıtlar bulunabilir; Windows Update ekranından kontrol edebilirsin."),
  panelActions(button("Yeniden tara","Sistem taramasını yenile",refreshFromPopup,"primary")));
}
function showSecurity(){
 const uac=inventory?.uac_enabled;
 const reboot=inventory?.reboot_pending===true;
 const reasons=inventory?.reboot_reasons??[];
 systemPopup("Güvenlik Merkezi",
  panelHero("◇","Sistem denetimi","Windows güvenlik ayarları ve paket yöneticisinin durumu.","teal"),
  statusList(
   statusLine("WinGet",inventory?.winget_version??"Sürüm doğrulanamadı",inventory?.winget_version?"Aktif":"Belirsiz",inventory?.winget_version?"green":"neutral"),
   statusLine("Kullanıcı Hesabı Denetimi (UAC)","Windows yetki denetimi",uac===true?"Etkin":uac===false?"Devre dışı":"Belirsiz",uac===true?"green":uac===false?"amber":"neutral"),
   statusLine("Microsoft Defender","Koruma durumu bu önizlemede ölçülmüyor.","Ölçülmedi"),
   statusLine("Yeniden başlatma",reasons.length?reasons.join(" "):"Kesin gereksinim doğrulanmadı.",reboot?"Windows işareti":reasons.length?"Dosya kaydı":"Belirsiz",reboot?"amber":"neutral")),
  panelActions(button("Windows Güvenliği","Windows Güvenliği'ni aç",()=>openTool("defender"),"primary"),button("UAC ayarları","UAC ayarlarını aç",()=>openTool("uac")),button("Yenile","Sistem taramasını yenile",refreshFromPopup)));
}
function showAbout(){
 const hero=panelHero("","Tamga","byGOG · Uygulama merkezi");
 const mark=hero.querySelector(".panel-mark")!;
 const img=el("img");img.src=brandImg.src;img.alt="";mark.append(img);
 systemPopup("Hakkında",hero,
  metrics(metric("Uygulama sürümü","0.1.0","Rust önizleme"),metric("Katalog",catalog?.UpdatedAt??"—",catalog?catalog.Applications.length+" uygulama · "+catalog.Categories.length+" kategori":undefined)),
  statusList(statusLine("Altyapı","Rust · Tauri · TypeScript","Masaüstü"),statusLine("WinGet",inventory?.winget_version??"Taranmadı",inventory?.winget_version?"Aktif":"Belirsiz",inventory?.winget_version?"green":"neutral")),
  diagnostics("Önizleme modu: paket kurma, kaldırma ve güncelleme işlemleri yürütülmez."),
  panelActions(button("Kapat","Hakkında penceresini kapat",()=>popup.close(),"primary")));
}
function sideButton(label:string,detail:string,icon:string,fn:()=>void,cls=""){
 const b=button("",label,fn,"side-action "+cls);const text=el("span","","side-action-text");text.append(el("strong",label),el("small",detail,"muted"));b.append(el("span",icon,"side-icon"),text,el("span","›","muted"));return b;
}
function renderTools(){
 sideTools.replaceChildren(
 sideButton("Güncelleme Merkezi",inventory?updateText():"Tarama bekleniyor","↻",()=>{updatesView=true;updateFilter="all";opSelect.value="upgrade";renderNav();render();grid.scrollTop=0;},"gold"),
 sideButton("Güvenlik Merkezi","Sistem durumunu incele","◇",showSecurity,"green"),
 sideButton("Microsoft Defender","Windows Güvenliği'ni aç","◈",()=>openTool("defender")),
 sideButton("UAC Ayarları","Windows ayarlarını aç","◉",()=>openTool("uac")),
 sideButton("Hakkında","Tamga · byGOG","ⓘ",showAbout),
 sideButton("WinGet",scanning?"Taranıyor…":inventory?.winget_version?"AKTİF · "+inventory.winget_version:inventory?"Doğrulanamadı":"Kontrol ediliyor",inventory?.winget_version?"✓":"↻",showWinget,inventory?.winget_version?"green":""));
}
function showWinget(){
 const n=updateCounts();
 const verified=catalog?.Applications.filter(a=>record(a)).length??0;
 systemPopup("WinGet durumu",
  panelHero("✓",inventory?.winget_version?"WinGet etkin":scanning?"WinGet taranıyor":"WinGet doğrulanamadı",inventory?.winget_version??"Windows paket yöneticisi",inventory?.winget_version?"teal":"blue"),
  metrics(metric("Kurulu (doğrulanan)",inventory?String(verified):"—","Tamga kataloğu"),metric("Güncelleme",inventory?String(n.confirmed):"—","Bilinen kurulu sürüm"),metric("Sürüm kontrolü",inventory?String(n.review):"—","Kurulu sürüm bilinmiyor")),
  statusList(statusLine("Paket taraması",lastScan?"Son tarama: "+lastScan:"Henüz tamamlanmadı",scanning?"Taranıyor":inventory?.complete?"Tamamlandı":inventory?"Kısmi":"Bekliyor",inventory?.complete?"green":inventory?"amber":"neutral")),
  diagnostics(inventory?.error??(inventory?.complete?"Paket listesi doğrulandı.":"WinGet taraması bekleniyor.")),
  panelActions(button("Yeniden tara","WinGet paketlerini yeniden tara",refreshFromPopup,"primary"),button("WinGet yardım / kurulum ↗","Microsoft WinGet yardım sayfası",()=>openTool("winget"))));
}
function logo(a:Entry){
 const icon=el("div","","app-icon");icon.setAttribute("aria-hidden","true");
 if(/^#[0-9a-f]{6}$/i.test(a.Color))icon.style.backgroundColor=a.Color;
 icon.append(el("span",a.Initial,"app-initial"));
 if(Object.hasOwn(logoPaths,a.Name)){
  const image=el("img");image.alt="";image.loading="lazy";image.decoding="async";
  image.addEventListener("load",()=>{icon.classList.add("has-logo");icon.style.removeProperty("background-color");},{once:true});
  image.addEventListener("error",()=>image.remove(),{once:true});icon.append(image);image.src=logoPaths[a.Name];
 }
 return icon;
}
function badge(a:Entry){return el("span",labels[state(a)],"state "+state(a));}
function visibleEntries(){
 if(!catalog)return [];
 const q=search.value.trim().toLocaleLowerCase("tr");
 return catalog.Applications.filter(a=>(updatesView?(state(a)==="update"||state(a)==="review")&&(updateFilter==="all"||state(a)===updateFilter):!category||a.Category===category)&&[a.Name,a.Description,a.Id??""].some(s=>s.toLocaleLowerCase("tr").includes(q)));
}
function renderNav(){
 nav.replaceChildren();if(!catalog)return;
 for(const item of [{Name:"",Display:"Tüm uygulamalar"},...catalog.Categories]){
  const b=button("",item.Display,()=>{category=item.Name;updatesView=false;renderNav();render();grid.scrollTop=0;},!updatesView&&item.Name===category?"active":"");
  b.setAttribute("aria-pressed",String(!updatesView&&item.Name===category));b.append(el("span",item.Display),el("small",String(catalog.Applications.filter(a=>!item.Name||a.Category===item.Name).length),"nav-count"));nav.append(b);
 }
}
function setSelection(){total.textContent=selected.size?selected.size+" uygulama seçildi":"Henüz uygulama seçilmedi";clear.disabled=preview.disabled=!selected.size;}
function renderStats(){
 if(!catalog)return;
 const installed=catalog.Applications.filter(a=>record(a)).length;
 catalogStat.textContent=catalog.Applications.length+" uygulama · "+catalog.Categories.length+" kategori";
 installedStat.textContent=scanning?"Sistem taranıyor…":inventory?installed+" kurulu"+(!inventory.complete?" (doğrulanan)":""):"Tarama bekleniyor";
 updateStat.textContent=inventory?updateText():"Güncellemeler —";
 rebootStat.hidden=!(inventory?.reboot_reasons?.length);
 rebootStat.classList.toggle("warn",inventory?.reboot_pending===true);
 rebootStat.textContent=inventory?.reboot_pending===true?"Windows yeniden başlatma kaydı":"Bekleyen dosya kaydı";
 renderTools();
}
function updateDashboard(){
 const n=updateCounts();const dash=el("section","","update-dashboard");
 const title=el("div","","update-dashboard-head");
 const copy=el("div");copy.append(el("h3","Uygulama güncellemeleri"),el("p",lastScan?"Son tarama: "+lastScan:"Sistem taraması bekleniyor","muted"));
 const refresh=button(scanning?"Taranıyor…":"↻ Yenile","Güncellemeleri yeniden tara",()=>void scan());refresh.disabled=scanning;title.append(copy,refresh);
 const filters=el("div","","update-filters");
 for(const [value,label,num] of [["all","Tümü",n.confirmed+n.review],["update","Güncelleme",n.confirmed],["review","Sürümü belirsiz",n.review]] as const){
  const b=button(label+" · "+num,label,()=>{updateFilter=value;render();},updateFilter===value?"active":"");b.setAttribute("aria-pressed",String(updateFilter===value));filters.append(b);
 }
 dash.append(title,metrics(metric("Güncelleme",inventory?String(n.confirmed):"—","Bilinen kurulu sürüm","accent"),metric("Kontrol gerekli",inventory?String(n.review):"—","Kurulu sürüm bilinmiyor","caution")),filters);
 return dash;
}
function versionPair(p:Package){
 const row=el("div","","version-pair");
 const left=el("div");left.append(el("small","Kurulu"),el("strong",versionLabel(p.installed)));
 const right=el("div");right.append(el("small","Sunulan"),el("strong",versionLabel(p.available)));
 row.append(left,el("span","→","version-arrow"),right);return row;
}
function render(){
 if(!catalog)return;renderStats();
 const vis=visibleEntries();categoryTitle.textContent=updatesView?"Güncelleme Merkezi":category||"Tüm uygulamalar";
 status.textContent=vis.length+" katalog kaydı";
 grid.replaceChildren();
 if(updatesView)grid.append(updateDashboard());
 let renderedRows=0;
 for(const a of vis){
  renderedRows++;
  const card=el("article","",updatesView?"app-card update-card":"app-card");if(/^#[0-9a-f]{6}$/i.test(a.Color))card.style.borderLeftColor=a.Color;
  const content=el("div","","app-content");content.append(el("h2",a.Name),el("p",a.Description,"muted"));
  const p=record(a);if(p&&updateKind(p))content.append(updatesView?versionPair(p):el("small",versionLabel(p.installed)+" → "+p.available,"version-text"));
  const row=el("div","","card-actions");
  row.append(badge(a));
  if(p)row.append(button("▶",a.Name+" uygulamasını aç",()=>void launch(a),"icon-button launch"));
  row.append(button("ⓘ",a.Name+" uygulama ayrıntıları",()=>void showDetail(a),"icon-button"));
  if(website(a))row.append(button("↗",a.Name+" resmî sitesini aç",()=>void openSite(a),"icon-button link"));
  if(p)row.append(button("🗑︎",a.Name+" kaldırma planını göster",()=>void showPlan([a.Name],"uninstall"),"icon-button danger"));
  if(isPackage(a)){
   const check=el("input");check.type="checkbox";check.checked=selected.has(a.Name);check.setAttribute("aria-label",a.Name+" seç");check.onchange=()=>{check.checked?selected.add(a.Name):selected.delete(a.Name);setSelection();};row.append(check);
  }
  card.append(logo(a),content,row);grid.append(card);
 }
 if(updatesView&&inventory){
   const known=new Set(catalog.Applications.map(a=>a.Id?.toLowerCase()));
   for(const p of inventory.packages.filter(p=>updateKind(p)&&(updateFilter==="all"||updateKind(p)===updateFilter)&&!known.has(p.id.toLowerCase())&&(!search.value||p.name.toLowerCase().includes(search.value.toLowerCase())))){
    renderedRows++;
    const row=el("article","","app-card update-card external");const content=el("div","","app-content");content.append(el("h2",p.name),el("p","Katalog dışı · "+p.id,"muted"),versionPair(p));row.append(el("div","↻","app-icon"),content,el("span",labels[updateKind(p)!],"state "+updateKind(p)));grid.append(row);
   }
 }
 if(!renderedRows)grid.append(el("p",updatesView?(scanning?"Güncellemeler taranıyor…":"Bu görünümde paket bulunamadı."):"Eşleşen uygulama bulunamadı.","empty-state"));
 all.disabled=!vis.some(isPackage);setSelection();
}
async function scan(){
 if(scanning)return;scanning=true;scanNote.textContent="WinGet ile kurulu paketler ve güncellemeler taranıyor…";render();
 try{inventory=await invoke<Inventory>("scan_system");packageMap=new Map(inventory.packages.map(p=>[p.id.toLowerCase(),p]));lastScan=new Date().toLocaleTimeString("tr-TR");scanNote.textContent=inventory.error??"Sistem tarandı · "+lastScan;scanNote.title=scanNote.textContent;}
 catch(e){inventory=null;packageMap.clear();showError(e);}
 finally{scanning=false;render();}
}
function metadata(text:string){
 const fields:Record<string,string>={};for(const line of text.split(/\r?\n/)){const m=line.match(/^\s*([^:]{2,70}):\s*(.+)$/);if(m)fields[m[1].trim().toLocaleLowerCase("tr")]=m[2].trim();}
 const get=(...keys:string[])=>keys.map(k=>fields[k.toLocaleLowerCase("tr")]).find(Boolean);
 return {version:get("Version","Sürüm"),publisher:get("Publisher","Yayıncı"),developer:get("Author","Developer","Yazar","Geliştirici"),license:get("License","Lisans"),type:get("Installer Type","Yükleyici Türü"),hash:get("Installer SHA256","Installer SHA-256","Yükleyici SHA256","Yükleyici SHA-256"),architecture:get("Architecture","Mimari"),tags:get("Tags","Etiketler"),url:get("Installer Url","Installer URL","Yükleyici URL'si")};
}
function field(label:string,value:string|undefined){const row=el("div","","field-row");row.append(el("dt",label),el("dd",value||"Belirtilmemiş"));return row;}
async function showDetail(a:Entry){
 const seq=++detailSequence;
 const p=record(a);drawerTitle.textContent="Uygulama ayrıntıları";
 const identity=el("div","","identity");const name=el("div");name.append(el("h2",a.Name),el("p",a.Category,"muted"));identity.append(logo(a),name);
 const stateBar=el("div","","detail-status");stateBar.append(el("span","PAKET DURUMU","muted"),badge(a));
 const versions=el("div","","versions");const installed=el("div","","version-box");installed.append(el("small","KURULU SÜRÜM","muted"),el("strong",p?versionLabel(p.installed):"—"));
 const available=el("div","","version-box");const versionText=el("strong",p?.available??"—");available.append(el("small","KATALOG SÜRÜMÜ","muted"),versionText);versions.append(installed,available);
 const fields=el("dl","","fields");fields.append(field("Paket kimliği",a.Id??undefined),field("Kaynak",isPackage(a)?source(a):a.Action??"Web"),field("Kategori",a.Category),field("Katalog tarihi",catalog?.UpdatedAt));
 const description=el("section","","detail-section");description.append(el("h3","Açıklama"),el("p",a.Description));
 const metaStatus=el("p",isPackage(a)?"WinGet ayrıntıları sorgulanıyor…":"Web / betik kaynağı; çalıştırılmaz.","muted");
 const meta=el("section","","detail-section");
 drawerBody.replaceChildren(identity,stateBar,versions,description,fields,metaStatus,meta);
 drawerFooter.replaceChildren();
 if(p){drawerFooter.append(button("Kaldırma planı","Kaldırma komutunu önizle",()=>void showPlan([a.Name],"uninstall"),"danger"),button("Aç","Uygulamayı başlat",()=>void launch(a)));}
 if(isPackage(a)&&!p)drawerFooter.append(button("Kurulum planı","Kurulum komutunu önizle",()=>void showPlan([a.Name],"install"),"primary"));
 if(website(a))drawerFooter.append(button("Resmî site","Resmî siteyi aç",()=>void openSite(a)));
 if(!drawer.open)drawer.showModal();
 if(!isPackage(a))return;
 try{
   const result=await invoke<ReadResult>("package_details",{name:a.Name});if(seq!==detailSequence||!drawer.open)return;
   if(!result.success){metaStatus.textContent="WinGet ayrıntıları alınamadı: "+result.code;meta.append(el("pre",result.stderr||result.stdout));return;}
   const m=metadata(result.stdout);versionText.textContent=m.version??p?.available??"—";
   fields.append(field("Yayıncı",m.publisher),field("Geliştirici",m.developer),field("Lisans",m.license),field("Yükleyici türü",m.type),field("Etiketler",m.tags),field("SHA-256",m.hash),field("Mimari",m.architecture));
   metaStatus.textContent="WinGet ayrıntıları alındı";
   const raw=el("details");raw.append(el("summary","WinGet ham çıktısı"),el("pre",result.stdout));meta.append(raw);
 }catch(e){if(seq===detailSequence&&drawer.open)metaStatus.textContent=String(e);}
}
async function showPlan(names:string[],operation:Operation){
 if(!names.length)return;
 if(drawer.open)drawer.close();openPopup("İşlem önizlemesi",el("p","Rust işlem planı hazırlanıyor…"));
 try{const plans=await invoke<Plan[]>("plan_packages",{names,operation});if(!popup.open)return;
 popupBody.replaceChildren(el("p","Yalnızca önizleme. Hiçbir paket işlemi çalıştırılmaz.","notice"));
 for(const p of plans){const item=el("section","","plan-item");item.append(el("h3",p.name),el("pre","winget "+p.args.map(a=>JSON.stringify(a)).join(" ")));popupBody.append(item);}
 }catch(e){if(popup.open)popupBody.replaceChildren(el("p",String(e)));}
}
search.oninput=()=>{render();grid.scrollTop=0;};
document.addEventListener("keydown",e=>{if(e.key==="F5"){e.preventDefault();void scan();}else if(e.key==="F1"){e.preventDefault();showHelp();}else if(e.ctrlKey&&e.key.toLowerCase()==="f"){e.preventDefault();search.focus();}});
invoke<Catalog>("catalog").then(data=>{catalog=data;category=data.Categories[0]?.Name??"";renderNav();render();void scan();}).catch(showError);
