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
