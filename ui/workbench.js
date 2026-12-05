"use strict";

const $ = id => document.getElementById(id);
const ops = new Map();
const remembered = new Map();
let groups = [], active = 5, current = null, values = {}, globalPixel = null;
let pixelMode = "global", lastGroup = "Stimulation", openGroup = "Stimulation";
let requestNumber = 0, cycleIndex = 0, toastTimer = 0;
const draftErrors = new Map();
const icons = {
  book:"M3 4c3-1 6-1 9 1v14c-3-2-6-2-9-1z M21 4c-3-1-6-1-9 1v14c3-2 6-2 9-1z",
  search:"M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  sliders:"M3 6h4m4 0h10M3 12h10m4 0h4M3 18h6m4 0h8 M8 3v6m6 0v6m-4 0v6",
  code:"M8 6l-6 6 6 6m8-12 6 6-6 6m-3-16-3 20",
  copy:"M8 7h12v14H8z M16 3H4v14",
  download:"M12 3v12m-5-5 5 5 5-5 M4 16v5h16v-5",
  wave:"M2 16h4V6h5v10h5V6h6",
  menu:"M3 6h18M3 12h18M3 18h18",
  chevron:"M9 4l8 8-8 8",
  Stimulation:"M2 13h4l3-9 5 17 3-11 2 3h3",
  Amplifier:"M4 3v18l17-9z M1 8h3m-3 8h3m16-4h3",
  NTD:"M3 17c3-9 5 6 8-4s5-7 10-9 M3 21h18",
  "Pixel array":"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  ADC:"M2 17h5v-4h5V9h5V5h5",
  Telemetry:"M2 12h4m2-6v12m4-16v20m4-16v12m2-6h4"
};

function elem(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(key) {
  const holder = elem("span");
  holder.dataset.icon = key;
  holder.setAttribute("aria-hidden","true");
  holder.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>';
  return holder;
}
function button(label, cls, fn) {
  const node = elem("button", cls, label);
  node.type = "button";
  node.addEventListener("click",fn);
  return node;
}
function bits(value, width) { return value.toString(2).padStart(width,"0"); }
function range(hi, lo) { return hi === lo ? "["+hi+"]" : "["+hi+":"+lo+"]"; }
function pixelOp(code) { return code === 12 || code === 17; }
function getOp() { return ops.get(active); }
// Keep both address editors coherent even if a user switches views before a reply arrives.
function setPixelDraft(p) {
  globalPixel = p;
  values.pixel_addr = ((p >> 4) << 3) | (p & 7);
  const dest = (p & 8) ? 17 : 12;
  if (dest !== active) { active = dest; header(); renderLibrary(); }
}
function globalFromLocal(code, addr) {
  return ((addr >> 3) << 4) | (code === 17 ? 8 : 0) | (addr & 7);
}
function notice(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; },2400);
}

function renderLibrary() {
  const q = $("search").value.trim().toLowerCase();
  const lib = $("library");
  lib.replaceChildren();
  for (const group of groups) {
    const matches = [...ops.values()].filter(op => {
      const keywords = [op.title, op.group, op.target, op.name, op.code, bits(op.code,5),
                        op.reserved ? "reserved" : ""].join(" ").toLowerCase();
      return op.group === group && q.split(/\s+/).every(word => keywords.includes(word));
    });
    if (!matches.length) continue;
    const wrap = elem("div","group");
    const expanded = q.length > 0 || openGroup === group;
    const head = button("", "grouphead", () => {
      if (q) $("search").value = "";
      openGroup = expanded && !q ? null : group;
      lastGroup = openGroup;
      renderLibrary();
    });
    head.setAttribute("aria-expanded",String(expanded));
    const arrow = icon("chevron"); arrow.classList.add("chev");
    head.append(icon(group),elem("span","",group),elem("span","groupcount",String(matches.length)),arrow);
    wrap.append(head);
    if (expanded) {
      const list = elem("div","oplist");
      for (const op of matches) {
        const link = button("", "oplink", () => { selectOperation(op.code); showRail(false); });
        link.title = op.name + " · " + op.target;
        link.setAttribute("aria-current",String(op.code === active));
        const label = elem("span","optext");
        label.append(elem("span","",op.title),elem("small","",op.reserved ? "Reserved · TBD" : op.target));
        link.append(label,elem("code","",bits(op.code,5)));
        list.append(link);
      }
      wrap.append(list);
    }
    lib.append(wrap);
  }
  if (!lib.children.length) lib.append(elem("p","noresults","No matching commands. Try a subsystem, opcode, or signal name such as OP_ADC_START."));
}
function showRail(show) {
  document.querySelector(".workspace").classList.toggle("railshown",show);
  $("railShade").hidden = !show;
  if(show) $("search").focus();
}
function header() {
  const op = getOp();
  $("breadcrumb").replaceChildren(elem("span","",op.group),elem("span","slash","/"),elem("span","",op.target));
  $("opTitle").textContent = op.title;
  $("opDesc").textContent = op.description;
  $("opName").textContent = op.name + "   ·   " + bits(op.code,5);
  const w = op.fields.reduce((n,f) => n + f.width,0);
  $("payloadSize").textContent = op.reserved ? "Width TBD" : w + (w===1?" bit":" bits");
}
function selectOperation(code) {
  active = code;
  const op = getOp();
  values = Object.fromEntries(op.fields.map(f => [f.key,0]));
  if (remembered.has(code)) Object.assign(values,remembered.get(code));
  globalPixel = null;
  if (pixelOp(code)) globalPixel = globalFromLocal(code, values.pixel_addr);
  openGroup = lastGroup = op.group;
  draftErrors.clear();
  cycleIndex = 0;
  closeExport();
  header();
  renderLibrary();
  renderControls();
  refresh();
}
function writeNotes() {
  const node = $("notes");
  node.replaceChildren();
  for (const [title,paragraph] of getOp().notes) {
    const box = elem("div","note");
    box.append(elem("b","",title),document.createTextNode(paragraph));
    node.append(box);
  }
}
function renderControls() {
  const op = getOp();
  const host = $("controls");
  host.replaceChildren();
  writeNotes();
  if (!op.fields.length) {
    host.append(elem("p","empty",op.reserved ?
      "Reserved opcode. The architecture has no payload definition for this entry." :
      "Opcode-only trigger. This command takes no payload. The lead-in is shown in the timing diagram."));
    return;
  }
  let offset = op.fields.reduce((n,f)=>n+f.width,0);
  for (const f of op.fields) {
    const item = elem("div","field"), row = elem("div","fieldhead");
    const upper = offset-1; offset -= f.width;
    const title = elem("h3","",f.title);
    title.id = "title-"+f.key;
    row.append(title,elem("code","range","P"+range(upper,offset)));
    const help = elem("p","help",f.help); help.id = "help-"+f.key;
    item.append(row,help);
    if (f.control === "choice" || f.control === "mask") {
      const container = elem("div","choices");
      container.setAttribute("role","group"); container.setAttribute("aria-labelledby",title.id);
      const options = f.options.map((label,i)=>({label,i}));
      if (f.control === "mask") options.reverse();
      for (const {label,i} of options) {
        const choice = button(label,"choice",()=>{
          values[f.key] = f.control === "mask" ? values[f.key] ^ (1 << i) : i;
          paintChoices(container,f);
          refresh();
        });
        choice.dataset.index = i;
        choice.title = f.control==="mask" ? f.key+"["+i+"]" : f.key+" = "+bits(i,f.width);
        container.append(choice);
      }
      paintChoices(container,f);
      item.append(container);
    } else {
      addNumeric(item,f);
    }
    host.append(item);
  }
}
function paintChoices(container,f) {
  for (const child of container.children) {
    const i = Number(child.dataset.index);
    const on = f.control === "mask" ? Boolean(values[f.key] & (1<<i)) : values[f.key] === i;
    child.setAttribute("aria-pressed",String(on));
  }
}
function readNumber(raw,max) {
  const text = raw.trim();
  if (!/^(?:\d+|0x[\da-f]+|0b[01]+)$/i.test(text)) return null;
  const n = Number(text);
  return Number.isInteger(n) && n>=0 && n<=max ? n : null;
}
function addNumeric(item,f) {
  const pixel = f.control === "pixel", globalMode = pixel && pixelMode === "global";
  const width = globalMode ? 8 : f.width, max = (1 << width) - 1;
  if (pixel) {
    const tools = elem("div","constraints");
    const mode = elem("select","modepick"); mode.setAttribute("aria-label","Pixel address format");
    for (const [value,label] of [["global","Global ID (0–255)"],["local","Local address (0–127)"]]) {
      const opt = elem("option","",label); opt.value=value; mode.append(opt);
    }
    mode.value=pixelMode;
    mode.addEventListener("change",()=>{pixelMode=mode.value; draftErrors.delete(f.key); renderControls(); refresh();});
    tools.append(mode,button("Address map","textbutton",openPixelMap));
    item.append(tools);
  }
  const box = elem("div","numberbox"), input = elem("input"), hint = elem("span","hintbits");
  input.type = "text"; input.id = "input-"+f.key; input.autocomplete="off"; input.spellcheck=false;
  input.setAttribute("aria-label",globalMode ? "Global pixel ID" : f.title);
  input.setAttribute("aria-describedby","help-"+f.key+" status-"+f.key);
  let n = globalMode ? globalPixel : values[f.key]; input.value = String(n);
  const slider = f.control === "slider" ? elem("input") : null;
  hint.id = "status-"+f.key;
  function showValue(v) {
    if(slider) slider.value=v;
    hint.textContent = pixel ? String(v)+" / "+max : "0x"+v.toString(16).toUpperCase().padStart(Math.ceil(width/4),"0");
    input.setAttribute("aria-invalid","false");
  }
  function edit() {
    n = readNumber(input.value,max);
    if (n === null) {
      const error = "Enter an integer from 0 to "+max+".";
      input.setAttribute("aria-invalid","true"); hint.textContent=error; draftErrors.set(f.key,error);
    } else {
      draftErrors.delete(f.key);
      if (globalMode) setPixelDraft(n);
      else {
        values[f.key]=n;
        if (pixel) globalPixel=globalFromLocal(active,n);
      }
      showValue(n);
    }
    refresh();
  }
  input.addEventListener("input",edit);
  box.append(input);
  if (slider) {
    slider.type="range"; slider.min=0; slider.max=max; slider.step=1;
    slider.setAttribute("aria-label",f.title+" slider");
    slider.addEventListener("input",()=>{input.value=slider.value;edit();}); box.append(slider);
  }
  box.append(hint); item.append(box); showValue(n);
}
function openPixelMap() {
  const grid = $("pixelGrid");
  grid.replaceChildren();
  for (let p=0;p<256;p++) {
    const b = button(String(p),(p & 8)?"right":"",()=>{
      $("pixelMap").close(); pixelMode="global"; setPixelDraft(p);
      draftErrors.delete("pixel_addr"); renderControls(); refresh();
    });
    b.title = "Global "+p+" · "+((p & 8)?"Right":"Left")+" bank";
    b.setAttribute("aria-pressed",String(p===globalPixel));
    grid.append(b);
  }
  $("pixelMap").showModal();
  grid.children[globalPixel ?? 0].focus();
}
function canExport(enabled) {
  for (const id of ["copyBits","copySV","exportOpen"]) $(id).disabled = !enabled;
  if (!enabled) closeExport();
}
function clearPreview(reason) {
  current=null; canExport(false);
  $("wordSize").textContent="—"; $("cycleCount").textContent="—";
  $("bitWord").replaceChildren(elem("span","unavailable",reason));
  $("legend").hidden=true; $("mapping").hidden=true; $("fieldRows").replaceChildren();
  $("timingContent").replaceChildren(elem("p","empty","A complete, defined instruction is required to display the pin timing."));
}
async function refresh() {
  const seq=++requestNumber;
  current=null; canExport(false);
  if (getOp().reserved) { clearPreview("Payload undefined"); return; }
  if (draftErrors.size) { clearPreview("Check the highlighted input"); return; }
  remembered.set(active,{...values});
  const data={code:active,values:{...values}};
  if (pixelOp(active) && pixelMode==="global") data.global_pixel=globalPixel;
  try {
    const res=await fetch("/api/encode",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    const result=await res.json();
    if (seq!==requestNumber) return;
    if (!res.ok) throw new Error(result.error || "Encoding failed.");
    const bankChanged=result.code!==active;
    active=result.code; current=result; values={...result.values}; globalPixel=result.global_pixel;
    remembered.set(active,{...values});
    if(bankChanged) { header();renderLibrary(); }
    renderOutput();
    canExport(true);
  } catch(err) {
    if (seq===requestNumber) { clearPreview("Encoder unavailable"); notice(err.message+" Check that the Python launcher is running."); }
  }
}
function renderOutput() {
  const r=current;
  $("legend").hidden=false;
  $("legend").lastElementChild.hidden=!r.payload;
  $("wordSize").textContent=r.width+" bits";
  const word=$("bitWord"); word.replaceChildren(elem("span","headbits",r.opcode));
  for(const field of r.fields) word.append(elem("span","databits",field.bits));
  word.setAttribute("aria-label","Instruction "+r.instruction);
  $("mapping").textContent=r.detail; $("mapping").hidden=!r.detail;
  const rows=$("fieldRows"); rows.replaceChildren();
  function row(key,bounds,word) {
    const tr=elem("tr"); tr.append(elem("td","",key),elem("td","",bounds),elem("td","",word)); rows.append(tr);
  }
  row("opcode","H[4:0]",r.opcode);
  for(const f of r.fields) row(f.key,"P"+range(f.hi,f.lo),f.bits);
  $("cycleCount").textContent=r.asserted_clocks+" clocks high";
  cycleIndex=Math.min(cycleIndex,r.cycles.length-1);
  renderWave();
}

function renderWave() {
  const r=current, host=$("timingContent");
  if(!r) return;
  host.replaceChildren();
  const scroll=elem("div","wavescroll"); host.append(scroll);
  const W=Math.max(650,Math.min(1850,host.clientWidth-32)), H=134, left=94;
  const n=r.cycles.length, step=(W-left-8)/n;
  const ns="http://www.w3.org/2000/svg";
  function svg(tag,attrs,parent,text) {
    const node=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    if(text!==undefined) node.textContent=text;
    if(parent) parent.append(node);
    return node;
  }
  const graph=svg("svg",{viewBox:"0 0 "+W+" "+H,class:"wave",role:"group","aria-label":"Input pin values by clock period"},scroll);
  const x=i=>left+i*step;
  const tx=(xpos,y,text,attrs={})=>svg("text",{x:xpos,y,...attrs},graph,text);
  const line=(x1,y1,x2,y2,attrs)=>svg("line",{x1,y1,x2,y2,...attrs},graph);
  function band(start,count,label,fill) {
    const xpos=x(start),w=count*step;
    svg("rect",{x:xpos+1,y:6,width:Math.max(w-2,1),height:19,rx:3,fill},graph);
    tx(xpos+w/2,19,label,{"font-size":w<40?9:11,"text-anchor":"middle"});
  }
  band(0,1,"Lead","#e8eeee"); band(1,5,"Opcode","#d4eee7");
  if(r.payload) band(6,r.payload.length,"Payload","#f7e8d2");
  band(n-1,1,step<46?"End":"Release","#e8eeee");
  const cursor=svg("rect",{x:x(cycleIndex),y:28,width:step,height:100,rx:2,fill:"#deeee9"},graph);
  for(let i=0;i<=n;i++) line(x(i),29,x(i),125,{stroke:"#ccd9d7","stroke-width":.7,"stroke-dasharray":"2 3"});
  tx(0,48,"Cycle",{"font-size":11}); tx(0,79,"CONFIG_EN",{class:"sig"}); tx(0,110,"SERIAL_IN",{class:"sig"});
  for(let i=0;i<n;i++) tx(x(i)+step/2,48,String(i),{"text-anchor":"middle","font-size":11});
  function trace(key,hi,lo,color) {
    let d="",prev=null;
    for(let i=0;i<n;i++) {
      const v=r.cycles[i][key];
      if(v===null) {
        line(x(i)+1,(hi+lo)/2,x(i+1)-1,(hi+lo)/2,{stroke:"#7c9193","stroke-dasharray":"3 3"}); prev=null; continue;
      }
      const y=v?hi:lo;
      if(prev===null) d+=" M "+x(i)+" "+y;
      else if(prev!==y) d+=" V "+y;
      d+=" H "+x(i+1);prev=y;
    }
    svg("path",{d,fill:"none",stroke:color,"stroke-width":2.3,"stroke-linejoin":"round"},graph);
  }
  trace("config_en",64,82,"#187968"); trace("serial_in",96,115,"#976021");
  const footer=elem("div","wavefooter");
  footer.setAttribute("aria-live","off"); host.append(footer);
  function inspect(i) {
    cycleIndex=i; cursor.setAttribute("x",x(i));
    const c=r.cycles[i];
    const note=c.phase==="Lead-in" ? "Wake the router" : c.phase==="Release" ? "Release CONFIG_EN" :
      c.phase==="Opcode" ? "Header["+c.bit+"]" : c.field+" · P["+c.bit+"]";
    footer.replaceChildren(elem("b","","Cycle "+i+" · "+c.phase),elem("span","",note),
      elem("code","","CONFIG_EN="+c.config_en+"  SERIAL_IN="+(c.serial_in===null?"unspecified":c.serial_in)));
  }
  for(let i=0;i<n;i++) {
    const hit=svg("rect",{x:x(i),y:4,width:step,height:122,fill:"transparent",class:"cyclehit",
      tabindex:i===cycleIndex?0:-1,role:"button","aria-label":"Inspect clock "+i+", "+r.cycles[i].phase},graph);
    const pick=()=>{graph.querySelectorAll(".cyclehit").forEach(node=>node.setAttribute("tabindex",node===hit?0:-1));inspect(i);};
    hit.addEventListener("pointerenter",pick); hit.addEventListener("click",pick); hit.addEventListener("focus",pick);
    hit.addEventListener("keydown",e=>{
      if(e.key==="ArrowLeft"||e.key==="ArrowRight") {
        e.preventDefault();
        const next=Math.min(n-1,Math.max(0,i+(e.key==="ArrowRight"?1:-1)));
        graph.querySelectorAll(".cyclehit")[next].focus();
      }
    });
  }
  inspect(cycleIndex);
}

function closeExport() { $("exportMenu").hidden=true; $("exportOpen").setAttribute("aria-expanded","false"); }
function download(format) {
  if(!current) return;
  const r=current;
  let body, type;
  if(format==="json") {
    body=JSON.stringify(r,null,2)+"\n"; type="application/json";
  } else {
    const columns=["cycle","config_en","serial_in","phase","field","bit"];
    body=[columns.join(","),...r.cycles.map(row=>columns.map(k=>row[k]??"").join(","))].join("\r\n")+"\r\n";
    type="text/csv";
  }
  const url=URL.createObjectURL(new Blob([body],{type}));
  const a=elem("a"); a.href=url; a.download=r.operation.toLowerCase()+"."+format;
  document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
  closeExport();
}
async function copyValue(key,label) {
  if(!current) return;
  const text=current[key];
  try {
    await navigator.clipboard.writeText(text);
    notice(label+" copied");
  } catch {
    const area=elem("textarea"); area.value=text; document.body.append(area); area.select();
    const copied=document.execCommand("copy"); area.remove();
    if(copied) notice(label+" copied");
    else window.prompt("Copy the "+label.toLowerCase(),text);
  }
}
async function start() {
  document.querySelectorAll("[data-icon]").forEach(node=>node.replaceWith(icon(node.dataset.icon)));
  $("railOpen").onclick=()=>showRail(true); $("railClose").onclick=()=>showRail(false); $("railShade").onclick=()=>showRail(false);
  $("search").addEventListener("input",()=>{if(!$("search").value)openGroup=lastGroup;renderLibrary();});
  $("guideOpen").onclick=()=>$("guide").showModal();
  document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>b.closest("dialog").close());
  $("copyBits").onclick=()=>copyValue("instruction","Instruction");
  $("copySV").onclick=()=>copyValue("verilog","SystemVerilog literal");
  $("exportOpen").onclick=()=>{
    const open=$("exportMenu").hidden; $("exportMenu").hidden=!open; $("exportOpen").setAttribute("aria-expanded",String(open));
  };
  $("exportCsv").onclick=()=>download("csv"); $("exportJson").onclick=()=>download("json");
  document.addEventListener("click",e=>{if(!e.target.closest(".exportwrap"))closeExport();});
  document.addEventListener("keydown",e=>{
    if(document.querySelector("dialog[open]"))return;
    if(e.key==="Escape") { closeExport(); showRail(false); }
    if(e.key==="/" && !e.ctrlKey && !e.metaKey && !["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName)) {
      e.preventDefault(); if(window.innerWidth<=920)showRail(true);
      $("search").focus();
    }
  });
  const observer=new ResizeObserver(entries=>{
    const w=Math.round(entries[0].contentRect.width);
    if(w!==start.waveWidth){start.waveWidth=w;renderWave();}
  });
  observer.observe($("timingContent"));
  try {
    const response=await fetch("/api/catalog");
    if(!response.ok)throw new Error("Operation catalog unavailable.");
    const catalog=await response.json();
    groups=catalog.groups; catalog.operations.forEach(op=>ops.set(op.code,op));
    remembered.set(5,{channel_addr:2,amplitude:341});
    selectOperation(5);
  } catch(err) {
    clearPreview("Cannot load catalog"); $("opDesc").textContent="Open the address printed by neuromop.py. "+err.message;
  }
}
start();
