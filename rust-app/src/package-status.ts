/** WinGet can suggest an update even when the installed version is unknown. */
export function installedVersionKnown(version: string | null | undefined): boolean {
  return Boolean(version?.trim()) && !/^(unknown|bilinmiyor|belirsiz|n\/a|—|-|<unknown>)$/i.test(version!.trim());
}
export function updateKind(p: {installed: string; available: string | null}): "update" | "review" | null {
  if (!p.available || !installedVersionKnown(p.available)) return null;
  return installedVersionKnown(p.installed) ? "update" : "review";
}

export function searchKey(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replaceAll("ı","i");
}
export function searchMatch(query:string, ...fields:string[]) {
  const haystack=searchKey(fields.join(" "));
  return searchKey(query).trim().split(/\s+/).every(word=>haystack.includes(word));
}

export const lookupTTL=5*60*1000;
export type LookupPackage={name:string;id:string;installed:string;available:string|null;source:string|null};
export type CachedLookup={time:number;value:LookupPackage|null};
export function cachedResult(item:unknown,id:string,now:number):CachedLookup|undefined{
 if(!item||typeof item!=="object"||!("time" in item)||!("value" in item))return;
 const {time,value}=item;
 if(typeof time!=="number"||!Number.isFinite(time)||now<time||now-time>=lookupTTL)return;
 if(value===null)return {time,value};
 const p=value as LookupPackage;
 if(!p||typeof p.id!=="string"||p.id.toLowerCase()!==id.toLowerCase()||
    typeof p.name!=="string"||typeof p.installed!=="string"||!p.installed||
    !(p.available===null||typeof p.available==="string")||
    !(p.source===null||typeof p.source==="string"))return;
 return {time,value:p};
}
export function updateSummary(current:number,unknown:number){
 const parts=[];
 if(current||!unknown)parts.push(current+" güncelleme");
 if(unknown)parts.push(unknown+" sürüm belirsiz");
 return parts.join(" · ");
}

export const inventoryTTL=60*60*1000;
export type Snapshot={
 key:string; time:number; winget:string; packages:LookupPackage[]; absent:string[];
 uac:boolean|null; reboot:boolean|null; reasons:string[];
};

// Absence is stored explicitly. A partial list must never turn a lookup error
// into an installable package. Never refresh the timestamp just by reading it.
export function readSnapshot(raw:string|null,key:string,now:number,ids:Map<string,string>):Snapshot|undefined{
 if(!raw)return;
 try{
  const data:Snapshot=JSON.parse(raw);
  if(!data||data.key!==key||!Number.isFinite(data.time)||data.time>now||now-data.time>=inventoryTTL||
    typeof data.winget!=="string"||!data.winget.trim()||!Array.isArray(data.packages)||!Array.isArray(data.absent)||
    !Array.isArray(data.reasons)||!data.reasons.every(s=>typeof s==="string")||
    ![true,false,null].includes(data.uac)||![true,false,null].includes(data.reboot))return;
  const installed=new Set<string>();
  for(const p of data.packages){
   if(!p?.id||!cachedResult({time:now,value:p},p.id,now))return;
   installed.add(p.id.toLowerCase());
  }
  for(const name of data.absent){
   const id=ids.get(name);
   if(!id||installed.has(id.toLowerCase()))return;
  }
  if(!installed.size&&!data.absent.length)return;
  return data;
 }catch{return;}
}

export function hiddenVersion(p:LookupPackage,hidden:ReadonlyMap<string,string>){
 return !!updateKind(p)&&hidden.get(p.id.toLowerCase())===p.available;
}
