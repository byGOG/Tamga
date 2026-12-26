// Display hints only. Package state comes from Rust verification.
export function terminalTone(line:string){
 const s=line.trim().toLowerCase();
 if(/^>\s*winget\b/.test(s))return "command";
 const exit=s.match(/^(?:çıkış kodu|exit code)\s*:\s*(\S+)/);
 if(exit)return /^(?:0+|0x0+)$/.test(exit[1])?"success":"error";
 if(/^!|^(error|fatal|failed|hata|başarısız)|\bfailed\b|başarısız|doğrulanamadı/.test(s))return "error";
 if(/^(warning|uyarı|notice)|başlatılmadı|iptal edildi|cancelled/.test(s))return "warning";
 if(/^(✓|successfully|başarıyla)|successfully installed|başarıyla tamamlandı/.test(s))return "success";
 if(/^(starting|downloading|installing|uninstalling|upgrading)|başlatılıyor|indiriliyor|yükleniyor|\d\s*%|%\s*\d/.test(s))return "progress";
 if(/^found\b|bulundu|\bverified\b|doğrulandı/.test(s))return "info";
 return "normal";
}

function paint(row:HTMLElement,line:string){
 const tone=terminalTone(line);
 row.className="term-"+tone;
 // Never interpret package output as HTML.
 row.textContent=line;
 if(tone!=="command")return;
 row.replaceChildren();
 for(const token of line.split(/(\s+)/)){
  if(!token.trim()){row.append(token);continue;}
  const part=document.createElement("span");
  part.className=token.startsWith("--")?"term-option":
   /^(install|upgrade|uninstall|download)$/.test(token)?"term-verb":
   token===">"||token==="winget"?"term-prompt":"term-value";
  part.textContent=token;
  row.append(part);
 }
}

export function terminalWriter(log:HTMLElement){
 let pending="",cr=false,size=0;
 let row=document.createElement("span");
 log.append(row);
 return (chunk:string,icon?:HTMLElement)=>{
  if(!chunk)return;
  const follow=log.scrollHeight-log.clientHeight-log.scrollTop<24;
  const text=cr&&chunk.startsWith("\n")?chunk.slice(1):chunk;
  cr=chunk.endsWith("\r");
  const parts=text.split(/\r\n?|\n/);
  for(const [i,part] of parts.entries()){
   pending=(pending+part).slice(-72000);
   const finished=i<parts.length-1;
   const clean=pending.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,"");
   paint(row,clean+(finished?"\n":""));
   if(i===0&&icon){
    row.classList.add("term-result");
    row.prepend(icon);
   }
   if(finished){
    size+=clean.length+1;
    pending="";
    row=document.createElement("span");
    log.append(row);
   }
  }
  while(size+pending.length>96000&&log.firstChild&&log.firstChild!==row){
   size-=log.firstChild.textContent?.length??0;
   log.firstChild.remove();
  }
  if(follow)log.scrollTop=log.scrollHeight;
 };
}
