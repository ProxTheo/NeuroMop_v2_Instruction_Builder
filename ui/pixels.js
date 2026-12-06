"use strict";
const $ = id => document.getElementById(id);
const bits = mode => mode.toString(2).padStart(2,"0");
const validMode = v => Number.isInteger(v) && v >= 0 && v <= 3;
const validPixel = v => Number.isInteger(v) && v >= 0 && v < 256;
const storageKey = "neuromop.v2.pixel-programmer.drafts.1";
const cells = [], buttons = [];
const draft = {
  scope:"full", arrayDefault:0, focus:{full:0,selected:0},
  full:new Map(), selected:new Map(), format:"csv"
};
let catalog, busy = false;

function saveDraft() {
  const data = {...draft, full:[...draft.full], selected:[...draft.selected]};
  try { sessionStorage.setItem(storageKey,JSON.stringify(data)); } catch { /* Edits remain in memory. */ }
}
function restoreDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(storageKey));
    if (!d || !["full","selected"].includes(d.scope) || !validMode(d.arrayDefault) ||
        !d.focus || !validPixel(d.focus.full) || !validPixel(d.focus.selected) ||
        !["csv","mem","json"].includes(d.format)) return;
    for(const k of ["full","selected"]) {
      if(!Array.isArray(d[k]) || d[k].length>256 ||
         !d[k].every(pair=>Array.isArray(pair)&&pair.length===2&&validPixel(pair[0])&&validMode(pair[1]))) return;
    }
    Object.assign(draft,d,{full:new Map(d.full),selected:new Map(d.selected)});
  } catch { /* A fresh or unavailable session starts with empty drafts. */ }
}
function el(tag,cls,text) {
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!==undefined)node.textContent=text;
  return node;
}
function effective(p) {
  const edits=draft[draft.scope];
  return edits.has(p) ? edits.get(p) : draft.scope==="full" ? draft.arrayDefault : null;
}
function count() { return draft.scope==="full" ? 256 : draft.selected.size; }
function setScope(scope) {
  draft.scope=scope;
  repaint();
}
function choosePixel(p,focus=false) {
  if(!validPixel(p))return;
  const previous=draft.focus[draft.scope];
  draft.focus[draft.scope]=p;
  drawCell(previous);drawCell(p);
  drawInspector();
  if(focus)cells[p].focus();
  saveDraft();
}
function chooseMode(mode) {
  draft[draft.scope].set(draft.focus[draft.scope],mode);
  repaint();
}
function removeEdit() {
  draft[draft.scope].delete(draft.focus[draft.scope]);
  repaint();
}
function drawCell(p) {
  const cell=cells[p],mode=effective(p),selected=(p===draft.focus[draft.scope]);
  const override=draft.scope==="full" && draft.full.has(p);
  const label=mode===null ? "Unconfigured" : bits(mode)+" "+catalog.modes[mode];
  cell.className="px"+(mode===null?"":" m"+mode)+(override?" override":"");
  cell.lastElementChild.textContent=mode===null?"—":bits(mode);
  cell.setAttribute("aria-pressed",String(selected));
  cell.tabIndex=selected?0:-1;
  cell.title="Pixel "+p+" · "+catalog.pixels[p].bank+" bank · "+label+(override?" · override":"");
  cell.setAttribute("aria-label",cell.title);
}
function drawInspector() {
  const p=draft.focus[draft.scope],a=catalog.pixels[p],mode=effective(p);
  const explicit=draft[draft.scope].has(p),full=draft.scope==="full";
  $("pixelTitle").textContent="Pixel "+p;
  $("bankTag").textContent=a.bank+" bank";
  $("localDecimal").textContent=a.local_address;
  $("localBits").textContent=a.address_bits;
  $("membership").textContent=full?(explicit?"Override":"Array default"):(explicit?"Queued":"Unconfigured");
  $("membership").classList.toggle("custom",explicit);
  $("editHint").textContent=full?"Choose a mode to override the array default.":
    explicit?"Choosing another mode updates this entry.":"Choose a mode to add this pixel to the export.";
  buttons.forEach((b,i)=>b.setAttribute("aria-pressed",String(i===mode)));
  $("revert").textContent=full?"Use array default":"Remove from export";
  $("revert").disabled=!explicit;
  $("word").hidden=mode===null;
  $("emptyWord").hidden=mode!==null;
  $("headerBits").textContent=a.opcode;
  $("addressBits").textContent=a.address_bits;
  $("modeBits").textContent=mode===null?"—":bits(mode);
  $("rtlView").hidden=mode===null;
  if(mode!==null)$("rtlView").textContent="RTL: OP1_OUT = "+(mode&1)+"  ·  OP2_OUT = "+(mode>>1);
}
function drawExport() {
  const n=count();
  $("exportText").textContent="Export "+n+" pixel"+(n===1?"":"s");
  $("export").disabled=busy||n===0;
}
function repaint() {
  const full=draft.scope==="full";
  $("fullScope").setAttribute("aria-pressed",String(full));
  $("selectedScope").setAttribute("aria-pressed",String(!full));
  $("defaultLabel").hidden=!full;
  $("queueNote").hidden=full;
  $("defaultMode").value=draft.arrayDefault;
  $("scopeHint").textContent=full?"Set a shared default, then override individual pixels in the array.":
    "Choose individual pixels and assign a mode to build your export.";
  const n=draft.full.size;
  $("summary").textContent=full?(256-n)+" inherited · "+n+" override"+(n===1?"":"s"):
    draft.selected.size+" queued · "+(256-draft.selected.size)+" unconfigured";
  $("legendUnconfigured").hidden=full;
  $("legendOverride").hidden=!full;
  for(let i=0;i<256;i++)drawCell(i);
  drawInspector();drawExport();saveDraft();
  $("footerText").textContent="Each cell shows its global ID and two-bit mode. Select a cell or use the arrow keys.";
}
function navigate(event,p) {
  let target;
  switch(event.key) {
    case "ArrowLeft":target=p%16===0?p:p-1;break;
    case "ArrowRight":target=p%16===15?p:p+1;break;
    case "ArrowUp":target=Math.max(p%16,p-16);break;
    case "ArrowDown":target=Math.min(240+p%16,p+16);break;
    case "Home":target=event.ctrlKey?0:p-p%16;break;
    case "End":target=event.ctrlKey?255:p-p%16+15;break;
    default:return;
  }
  event.preventDefault();choosePixel(target,true);
}
function buildUI() {
  const map=document.createDocumentFragment();
  for(const a of catalog.pixels) {
    const p=a.global_pixel,b=el("button","px");
    const col=p%16;
    b.style.gridColumn=String(col+1+(col>=8?1:0));
    b.style.gridRow=String(Math.floor(p/16)+1);
    b.append(el("span","id",String(p)),el("span","raw"));
    b.addEventListener("click",()=>choosePixel(p));
    b.addEventListener("keydown",event=>navigate(event,p));
    cells.push(b);map.append(b);
  }
  $("array").append(map);
  for(const [mode,name] of catalog.modes.entries()) {
    const opt=el("option","",bits(mode)+" · "+name);
    opt.value=mode;$("defaultMode").append(opt);
    const b=el("button","mode-button m"+mode);
    b.append(el("i","swatch"),el("span","",name),el("code","",bits(mode)));
    b.addEventListener("click",()=>chooseMode(mode));
    buttons.push(b);$("modeButtons").append(b);
    const key=el("span","legend-item m"+mode);
    key.append(el("i","swatch"),el("code","",bits(mode)),el("span","",name));$("legend").append(key);
  }
  const empty=el("span","legend-item");empty.id="legendUnconfigured";
  empty.append(el("i","swatch"),el("span","","— Unconfigured"));
  const over=el("span","override-key");over.id="legendOverride";
  over.append(el("i"),el("span","","Override"));
  $("legend").append(empty,over);
}
async function exportDraft() {
  const n=count();
  if(busy||!n)return;
  const scope=draft.scope,fmt=draft.format;
  const body={scope,format:fmt,default_mode:scope==="full"?draft.arrayDefault:null,edits:[...draft[scope]]};
  busy=true;drawExport();
  try {
    const res=await fetch("/api/pixels/export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!res.ok)throw new Error((await res.json()).error || "Export failed.");
    const blob=await res.blob(),url=URL.createObjectURL(blob);
    const link=el("a");
    link.href=url;link.download="neuromop_"+scope+"_"+n+"_pixels."+fmt;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2500);
    $("footerText").textContent="Exported "+n+" pixel command"+(n===1?"":"s")+" to "+link.download+".";
  } catch(error) {
    $("footerText").textContent="Export failed. "+error.message;
  } finally {busy=false;drawExport();}
}
function openGuide(wiring) {
  $("help").showModal();
  if(wiring)$("wiringTitle").scrollIntoView({block:"nearest"});
  else $("help").scrollTop=0;
}
async function start() {
  $("helpButton").onclick=()=>openGuide(false);
  $("wiringButton").onclick=()=>openGuide(true);
  $("closeHelp").onclick=()=>$("help").close();
  try {
    const res=await fetch("/api/pixels");
    if(!res.ok)throw new Error("The address map could not be loaded.");
    catalog=await res.json();
    restoreDraft();buildUI();
    $("fullScope").onclick=()=>setScope("full");
    $("selectedScope").onclick=()=>setScope("selected");
    $("defaultMode").onchange=e=>{draft.arrayDefault=Number(e.target.value);repaint();};
    $("revert").onclick=removeEdit;
    $("export").onclick=exportDraft;
    $("format").value=draft.format;
    $("format").onchange=e=>{draft.format=e.target.value;saveDraft();};
    for(const id of ["fullScope","selectedScope","defaultMode"])$(id).disabled=false;
    repaint();
  } catch(error) {
    $("footerText").textContent="Unable to load the programmer. Open the address printed by pixel_programmer.py. "+error.message;
  }
}
start();
