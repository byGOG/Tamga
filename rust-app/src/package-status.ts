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
