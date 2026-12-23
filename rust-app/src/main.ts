import { invoke } from "@tauri-apps/api/core";
import "./style.css";
import { logoPaths } from "./generated/logo-paths";

type Entry = {
  Name: string; Description: string; Category: string; Initial: string;
  Color: string; Id?: string | null; Action?: string | null; Url?: string | null;
  AdditionalPackages: { Name: string; Id: string }[];
};
type Catalog = {
  SchemaVersion: number; UpdatedAt: string;
  Categories: { Name: string; Display: string }[];
  Applications: Entry[]; OfficialWebsites: Record<string, string>;
};
type Operation = "install" | "upgrade" | "uninstall" | "download";
type ReadOperation = "version" | "installed" | "updates";
type Plan = {name: string; args: string[]};
type ReadResult = {success: boolean; code: number | null; stdout: string; stderr: string};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
const root = document.querySelector<HTMLDivElement>("#app")!;
const shell = el("div", "", "shell");
root.append(shell);
const sidebar = el("aside", "", "sidebar");
const brand = el("div", "", "brand");
const brandImage = el("img");
brandImage.src = "/brand-logos/tamga.png";
brandImage.alt = "";
brand.append(brandImage, el("span", "Tamga"));
sidebar.append(brand, el("p", "Rust önizleme · 0.1.0", "muted"));
const nav = el("nav");
nav.setAttribute("aria-label", "Kategoriler");
sidebar.append(nav);
const workspace = el("main", "", "workspace");
shell.append(sidebar, workspace);
const top = el("header", "", "top");
const heading = el("h1", "Uygulamalar");
const search = el("input");
search.type = "search";
search.placeholder = "Uygulama, açıklama veya paket kimliği ara";
search.setAttribute("aria-label", "Uygulama ara");
top.append(heading, search);
const status = el("p", "Katalog yükleniyor…", "status");
status.setAttribute("role", "status");
const grid = el("section", "", "cards");
grid.setAttribute("aria-label", "Uygulama listesi");
const actions = el("footer", "", "actions");
const total = el("span", "0 seçili", "count");
const opSelect = el("select");
opSelect.setAttribute("aria-label", "Paket işlemi");
for (const [value, label] of [["install","Kurulum"],["upgrade","Güncelleme"],["uninstall","Kaldırma"],["download","İndirme"]]) {
  const option = el("option", label); option.value = value; opSelect.append(option);
}
const preview = el("button", "İşlem planını göster", "primary");
preview.disabled = true;
const clear = el("button", "Seçimi temizle");
clear.disabled = true;
actions.append(total, opSelect, clear, preview);
const tools = el("details", "", "tools");
tools.append(el("summary", "WinGet durumu"));
const toolButtons = el("div", "", "tool-buttons");
const readButtons: HTMLButtonElement[] = [];
const output = el("pre", "WinGet henüz sorgulanmadı.");
output.setAttribute("aria-live", "polite");
for (const [label, operation] of [["Sürüm", "version"], ["Kurulu paketler", "installed"], ["Güncellemeler", "updates"]] as const) {
  const b = el("button", label); readButtons.push(b); toolButtons.append(b);
  b.addEventListener("click", async () => {
    readButtons.forEach(x => x.disabled = true);
    output.textContent = "WinGet sorgulanıyor…";
    try {
      const result = await invoke<ReadResult>("read_winget", {operation});
      output.textContent = (result.success ? "" : "WinGet çıkış kodu: " + result.code + "\n") +
        (result.stdout + "\n" + result.stderr).trim();
      if (!output.textContent.trim()) output.textContent = "WinGet çıktı vermedi.";
    } catch (error) { output.textContent = String(error); }
    finally { readButtons.forEach(x => x.disabled = false); }
  });
}
tools.append(toolButtons, output);
const dialog = el("dialog");
const dialogTitle = el("h2", "İşlem önizlemesi");
dialogTitle.id = "plan-title";
dialog.setAttribute("aria-labelledby", "plan-title");
const dialogBody = el("div", "", "plan-body");
const close = el("button", "Kapat");
close.addEventListener("click", () => dialog.close());
dialog.append(dialogTitle, dialogBody, close);
workspace.append(top, status, el("p", "Bu geliştirme sürümünde paket değişiklikleri yalnızca planlanır; hiçbir kurulum, kaldırma veya betik çalıştırılmaz.", "notice"), grid, actions, tools, dialog);
let catalog: Catalog | null = null;
let category = "";
const selected = new Set<string>();

const isPackage = (a: Entry) => Boolean(a.Id) && (!a.Action || a.Action === "Winget");
const setSelection = () => {
  total.textContent = selected.size + " seçili";
  preview.disabled = clear.disabled = selected.size === 0;
};
function renderNav() {
  nav.replaceChildren();
  if (!catalog) return;
  for (const item of [{Name:"", Display:"Tüm uygulamalar"}, ...catalog.Categories]) {
    const b = el("button", item.Display, item.Name === category ? "active" : "");
    b.setAttribute("aria-pressed", String(item.Name === category));
    b.onclick = () => { category = item.Name; renderNav(); render(); grid.scrollTop = 0; };
    nav.append(b);
  }
}
function render() {
  if (!catalog) return;
  const q = search.value.trim().toLocaleLowerCase("tr");
  const visible = catalog.Applications.filter(a => (!category || a.Category === category) &&
    [a.Name, a.Description, a.Id ?? ""].some(s => s.toLocaleLowerCase("tr").includes(q)));
  heading.textContent = category || "Tüm uygulamalar";
  status.textContent = visible.length + " kayıt · " + catalog.Categories.length + " kategori · " + catalog.UpdatedAt + " kataloğu";
  grid.replaceChildren();
  if (!visible.length) grid.append(el("p", "Eşleşen uygulama bulunamadı.", "muted"));
  for (const a of visible) {
    const card = el("article", "", "app-card");
    const icon = el("div", "", "app-icon");
    const initial = el("span", a.Initial, "app-initial");
    icon.append(initial);
    if (Object.hasOwn(logoPaths, a.Name)) {
      const image = el("img");
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      image.addEventListener("load", () => {
        icon.classList.add("has-logo");
        icon.style.removeProperty("background-color");
      }, {once: true});
      image.addEventListener("error", () => image.remove(), {once: true});
      icon.append(image);
      image.src = logoPaths[a.Name];
    }
    if (/^#[0-9a-f]{6}$/i.test(a.Color)) icon.style.backgroundColor = a.Color;
    icon.setAttribute("aria-hidden", "true");
    const content = el("div", "", "app-content");
    content.append(el("h2", a.Name), el("p", a.Description, "muted"),
      el("span", a.Action === "PowerShell" ? "POWERSHELL · sadece site" : isPackage(a) ? a.Id! : "WEB", "tag"));
    const row = el("div", "", "card-actions");
    if (a.Url || catalog.OfficialWebsites[a.Name]) {
      const site = el("button", "Resmî site");
      site.setAttribute("aria-label", a.Name + " resmî sitesi");
      site.onclick = async () => {
        try { await invoke("open_website", {name:a.Name}); }
        catch (e) { status.textContent = String(e); }
      };
      row.append(site);
    }
    if (isPackage(a)) {
      const check = el("input"); check.type = "checkbox"; check.checked = selected.has(a.Name);
      const label = el("label", "", "select");
      label.append(check, document.createTextNode("Seç"));
      check.setAttribute("aria-label", a.Name + " seç");
      check.onchange = () => { check.checked ? selected.add(a.Name) : selected.delete(a.Name); setSelection(); };
      row.append(label);
    }
    card.append(icon, content, row);
    grid.append(card);
  }
  setSelection();
}
search.oninput = () => { render(); grid.scrollTop = 0; };
clear.onclick = () => { selected.clear(); render(); };
preview.onclick = async () => {
  const names = [...selected];
  const operation = opSelect.value as Operation;
  preview.disabled = true;
  dialogBody.replaceChildren(el("p", "Rust işlem planı hazırlanıyor…"));
  dialog.showModal();
  try {
    const plans = await invoke<Plan[]>("plan_packages", {names, operation});
    dialogBody.replaceChildren(el("p", "Yalnızca önizleme. Parametreler ayrı argümanlardır; komut çalıştırılmaz."));
    for (const p of plans) {
      const item = el("section", "", "plan-item");
      item.append(el("h3", p.name), el("pre", "winget " + p.args.map(a => JSON.stringify(a)).join(" ")));
      dialogBody.append(item);
    }
  } catch (e) { dialogBody.replaceChildren(el("p", String(e))); }
  finally { setSelection(); }
};
invoke<Catalog>("catalog").then(data => {
  catalog = data; renderNav(); render();
}).catch(e => {
  status.textContent = "Katalog yüklenemedi: " + String(e);
});
