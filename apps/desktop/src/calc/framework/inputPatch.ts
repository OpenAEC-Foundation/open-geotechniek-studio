// De invoer van een berekening wijzigen met een patch, met controle van elk veld. Zonder scherm.
import type { ProjectContext } from "./types";
import { getCalcCore } from "./cores";
import { switchPileType } from "../modules/pile-bearing-capacity/pile-systems";
import { getPileType } from "../modules/pile-bearing-capacity/catalog";
import { changeStandard, getStandard } from "../modules/pile-bearing-capacity/standards";
import type { PileInput } from "../modules/pile-bearing-capacity/types";
import { validateCapacityTable, type CapacityTableConfig } from "../modules/pile-bearing-capacity/capacity-table";
import { computeLateral, lateralExample, type LateralInput } from "../modules/laterally-loaded-pile/compute";
import { DEFAULT_ADVICE } from "../modules/foundation-advice/types";
import { computeDriving, defaultDrivingInput, type DrivingInput } from "../modules/driving-assessment/compute";

type ObjectValue = Record<string, unknown>;
export function object(value: unknown, label: string): ObjectValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} moet een object zijn`);
  return value as ObjectValue;
}
export function keys(value: ObjectValue, allowed: readonly string[]) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`Onbekend veld: ${key}`);
}
export function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} moet tekst bevatten`);
  return value;
}
export function number(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} moet een eindig getal zijn`);
  return value;
}
const numericInputs = ["sideBMm", "maxLengthM", "diameterMm", "wallThicknessMm", "baseDiameterMm", "axialStiffnessKn", "pileTopNap", "pileToeNap", "waterNap", "excavationNap", "nEd", "nEk", "gammaM", "gammaFnk", "negKleefBottomNap", "posKleefTopNap", "ksMinFactor"];
const optionalInputs = ["sideBMm", "maxLengthM", "baseDiameterMm", "axialStiffnessKn", "posKleefTopNap", "standard", "timberTaper", "projectFactors", "capacityTable", "concreteExtension", "presets", "capPointQc15"];
const numberList = (value: unknown, label: string) => { if (!Array.isArray(value) || !value.length) throw new Error(`${label} moet een niet-lege lijst zijn`); return value.map((v) => number(v, label)); };
function pilePatch(input: unknown, patch: unknown, ctx: ProjectContext): PileInput {
  const fields = object(patch, "Invoerpatch");
  keys(fields, [...numericInputs, "cptId", "standard", "pileTypeId", "soilProfile", "timberTaper", "projectFactors", "capacityTable", "concreteExtension", "presets", "capPointQc15"]);
  let next = structuredClone(object(input, "Berekeningsinvoer"));
  if (fields.standard != null && fields.standard !== next.standard) {
    const standard = text(fields.standard, "Normversie") as NonNullable<PileInput["standard"]>;
    if (!getStandard(standard)) throw new Error("Onbekende normversie");
    next = changeStandard(next as unknown as PileInput, standard) as unknown as ObjectValue;
  }
  if (typeof fields.pileTypeId === "string" && fields.pileTypeId !== next.pileTypeId) {
    next = switchPileType(next as unknown as PileInput, fields.pileTypeId) as unknown as ObjectValue;
  }
  for (const [key, value] of Object.entries(fields)) {
    if (value === null && optionalInputs.includes(key)) { delete next[key]; continue; }
    if (numericInputs.includes(key)) next[key] = number(value, key);
    else if (key === "cptId") {
      if (value !== null && !ctx.cpts.has(text(value, key))) throw new Error("Sondering ontbreekt in het actieve project");
      next[key] = value;
    } else if (key === "standard") {
      const standard = text(value, key);
      if (!getStandard(standard as PileInput["standard"])) throw new Error("Onbekende normversie");
      next[key] = standard;
    } else if (key === "pileTypeId") {
      if (!getPileType(text(value, key))) throw new Error("Onbekend paaltype");
      next[key] = value;
    } else if (key === "soilProfile") {
      if (!Array.isArray(value)) throw new Error("Grondprofiel moet een lijst met lagen zijn");
      next[key] = value.map(item => {
        const layer = object(item, "Grondlaag");
        const numeric = ["startNap", "endNap", "gammaK", "gammaW", "phi"];
        keys(layer, ["kind", ...numeric]);
        if (!["sand-dry", "sand-wet", "clay", "peat"].includes(text(layer.kind, "Grondsoort"))) throw new Error("Onbekende grondsoort");
        for (const field of numeric) number(layer[field], field);
        return { ...layer };
      });
    } else if (key === 'capacityTable') {
      const config=object(value,'Draagvermogentabel');keys(config,['cptIds','toeNaps','sizesMm','targetKn','targetsKn','extraTypes','examples','tensionCalcId']);
      if(config.tensionCalcId!==undefined)text(config.tensionCalcId,'Trekberekening');
      validateCapacityTable(config as CapacityTableConfig);
      if(config.sizesMm!==undefined)config.sizesMm=numberList(config.sizesMm,'Paalmaten').map(v=>{if(v<=0)throw new Error('Paalmaten moeten positief zijn');return v;});
      if(config.targetKn!==undefined){const t=object(config.targetKn,'Zoekband');keys(t,['minKn','maxKn']);if(!(number(t.minKn,'minKn')>=0)||!(number(t.maxKn,'maxKn')>Number(t.minKn)))throw new Error('De bovengrens moet boven de ondergrens liggen');}
      if(config.examples!==undefined){if(!Array.isArray(config.examples))throw new Error('Voorbeelden moeten een lijst zijn');
        config.examples=config.examples.map(e=>{const x=object(e,'Voorbeeld');keys(x,['cptId','sizeMm','toeNap']);return {cptId:text(x.cptId,'Sondering'),sizeMm:number(x.sizeMm,'Maat'),toeNap:number(x.toeNap,'Puntniveau')};});}
      next[key]=structuredClone(config);
    } else if (key === 'concreteExtension') {
      const ext=object(value,'Betonopzetter');keys(ext,['jointNap','sizeMm','isCircular']);
      if(typeof ext.isCircular!=='boolean')throw new Error('isCircular moet waar of onwaar zijn');
      next[key]={jointNap:number(ext.jointNap,'Las'),sizeMm:number(ext.sizeMm,'Maat opzetter'),isCircular:ext.isCircular};
    } else if (key === 'presets') {
      const pr=object(value,'Instellingen');keys(pr,['sizesMm','extensions','extensionLengthsM','timberToeMm']);
      const out:ObjectValue={};
      if(pr.sizesMm!==undefined){const m=object(pr.sizesMm,'Maatreeksen');out.sizesMm=Object.fromEntries(Object.entries(m).map(([t,l])=>{if(!getPileType(t))throw new Error(`Onbekend paaltype: ${t}`);return [t,numberList(l,'Maatreeks')];}));}
      if(pr.extensions!==undefined){if(!Array.isArray(pr.extensions)||!pr.extensions.length)throw new Error('Opzetters moeten een niet-lege lijst zijn');
        out.extensions=pr.extensions.map(e=>{const x=object(e,'Opzetter');keys(x,['sizeMm','isCircular']);if(typeof x.isCircular!=='boolean')throw new Error('isCircular moet waar of onwaar zijn');return {sizeMm:number(x.sizeMm,'Maat'),isCircular:x.isCircular};});}
      if(pr.extensionLengthsM!==undefined)out.extensionLengthsM=numberList(pr.extensionLengthsM,'Opzetterlengtes');
      if(pr.timberToeMm!==undefined)out.timberToeMm=number(pr.timberToeMm,'Puntdiameter hout');
      next[key]=out;
    } else if (key === "capPointQc15") {
      if (typeof value !== "boolean") throw new Error("capPointQc15 moet waar of onwaar zijn");
      if (value) next[key] = true; else delete next[key];
    } else if (key === "timberTaper") {
      const taper = object(value, "Houttapsheid"); keys(taper, ["toeDiameterMm", "lengthM"]);
      next[key] = { toeDiameterMm: number(taper.toeDiameterMm, "Puntdiameter"), lengthM: number(taper.lengthM, "Tapse lengte") };
    } else if (key === "projectFactors") {
      const factors = object(value, "Projectfactoren");
      const numeric = ["alphaP", "alphaS", "alphaT", "beta", "s"];
      keys(factors, [...numeric, "source", "edition"]);
      for (const field of numeric) number(factors[field], field);
      text(factors.source, "Bron"); text(factors.edition, "Editie");
      next[key] = { ...factors };
    }
  }
  return next as unknown as PileInput;
}

function lateralPatch(input:unknown,patch:unknown):LateralInput {
  const fields=object(patch,'Horizontale invoerpatch'); keys(fields,[...Object.keys(lateralExample),'headNap','springOverrides','puDefaults','pileTable']);
  const next=structuredClone(object(input,'Horizontale invoer'));
  const validate=(values:ObjectValue,example:ObjectValue)=>{
    keys(values,Object.keys(example));
    for(const [key,value] of Object.entries(values)) {
      if(typeof example[key]==='number')number(value,key);
      else if(typeof value!==typeof example[key])throw new Error(`Ongeldig veld: ${key}`);
    }
  };
  for(const [key,value] of Object.entries(fields)) {
    if(key==='section') {
      const section=object(value,'Doorsnede');validate(section,lateralExample.section as unknown as ObjectValue);
      next.section={...object(next.section,'Doorsnede'),...section};
    } else if(key==='layers') {
      if(!Array.isArray(value)||value.length>40)throw new Error('Ongeldige grondlagen');
      next.layers=value.map(v=>{
        const layer=object(v,'Grondlaag');validate(layer,lateralExample.layers[0] as unknown as ObjectValue);
        for(const key of Object.keys(lateralExample.layers[0]).filter(k=>k!=='ultimate'))if(!(key in layer))throw new Error(`Grondlaag mist ${key}`);
        if(layer.ultimate!==undefined){const ultimate=object(layer.ultimate,'Grensweerstandprofiel');keys(ultimate,['atSurfaceKnM','gradientKnM2','capKnM']);for(const key of ['atSurfaceKnM','gradientKnM2','capKnM'])number(ultimate[key],key);layer.ultimate={...ultimate};}
        return {...layer};
      });
    } else if(key==='headNap') {
      if(value===null)delete next.headNap; else next.headNap=number(value,'Paalkop');
    } else if(key==='springOverrides') {
      if(value===null){delete next.springOverrides;continue;}
      const o=object(value,'Eigen beddingswaarden');
      next.springOverrides=Object.fromEntries(Object.entries(o).map(([id,row])=>{const r=object(row,'Beddingswaarde');keys(r,['low','high']);
        return [id,Object.fromEntries(Object.entries(r).map(([sc,v])=>[sc,number(v,`kh ${id} ${sc}`)]))];}));
    } else if(key==='pileTable') {
      if(value===null){delete next.pileTable;continue;}
      const t=object(value,'Paaltabel');keys(t,['rows','maxDisplacementMm','examples']);
      if(!Array.isArray(t.rows)||!t.rows.length||t.rows.length>200)throw new Error('De paaltabel vraagt 1 tot 200 palen');
      const rows=t.rows.map(v=>{const r=object(v,'Paal');keys(r,['id','name','count','headForceKn','headMomentKnM','nEdKn','lengthM','diameterMm']);
        const row:ObjectValue={id:text(r.id,'Paal-ID'),name:text(r.name,'Paalnaam'),headForceKn:number(r.headForceKn,'H'),headMomentKnM:number(r.headMomentKnM,'M'),nEdKn:number(r.nEdKn,'N')};
        for(const k of ['count','lengthM','diameterMm'])if(r[k]!==undefined){const x=number(r[k],k);if(!(x>0))throw new Error(`${k} moet positief zijn`);row[k]=x;}
        return row;});
      if(new Set(rows.map(r=>r.id)).size!==rows.length)throw new Error('Paal-ID moet uniek zijn');
      const table:ObjectValue={rows};
      if(t.maxDisplacementMm!==undefined){const m=number(t.maxDisplacementMm,'Grens kopverplaatsing');if(!(m>0))throw new Error('De grens voor de kopverplaatsing moet positief zijn');table.maxDisplacementMm=m;}
      if(t.examples!==undefined){if(!Array.isArray(t.examples))throw new Error('Voorbeelden moeten een lijst zijn');const ids=new Set(rows.map(r=>r.id));
        table.examples=t.examples.map(e=>{const id=text(e,'Voorbeeld');if(!ids.has(id))throw new Error(`Onbekende paal in voorbeelden: ${id}`);return id;});}
      next.pileTable=table;
    } else if(key==='puDefaults') {
      if(value===null){delete next.puDefaults;continue;}
      const o=object(value,'pu-profielen');
      next.puDefaults=Object.fromEntries(Object.entries(o).map(([id,row])=>{const r=object(row,'pu-profiel');keys(r,['atSurfaceKnM','gradientKnM2','capKnM']);
        return [id,{atSurfaceKnM:number(r.atSurfaceKnM,'pu,0'),gradientKnM2:number(r.gradientKnM2,'g'),capKnM:number(r.capKnM,'pu,max')}];}));
    } else {validate({[key]:value},lateralExample as unknown as ObjectValue);next[key]=value;}
  }
  const result=computeLateral(next as unknown as LateralInput);
  if(!result.ok)throw new Error(result.error);
  return next as unknown as LateralInput;
}
/** Funderingsadvies: tekstvelden, keuzes en lijsten met sonderingen en berekeningen. */
function advicePatch(input:unknown,patch:unknown) {
  const fields=object(patch,'Adviespatch');keys(fields,Object.keys(DEFAULT_ADVICE).concat(['floorLevelNap','groundwaterNap','cptIds','calcIds']));
  const next=structuredClone(object(input,'Adviesinvoer'));
  for(const [key,value] of Object.entries(fields)){
    if(value===null&&['floorLevelNap','groundwaterNap','cptIds','calcIds'].includes(key)){delete next[key];continue;}
    if(['designLifeYears','bearingQcMpa','bearingMinThicknessM','floorLevelNap','groundwaterNap'].includes(key))next[key]=number(value,key);
    else if(['appendixCpts','appendixCalcs','soilModel3d'].includes(key)){if(typeof value!=='boolean')throw new Error(`${key} moet waar of onwaar zijn`);next[key]=value;}
    else if(key==='status'){if(!['concept','definitief'].includes(String(value)))throw new Error('Status is concept of definitief');next[key]=value;}
    else if(key==='consequenceClass'){if(!['CC1','CC2','CC3'].includes(String(value)))throw new Error('Gevolgklasse is CC1, CC2 of CC3');next[key]=value;}
    else if(key==='cptIds'||key==='calcIds'){if(!Array.isArray(value))throw new Error(`${key} moet een lijst zijn`);next[key]=value.map(v=>text(v,key));}
    else next[key]=typeof value==='string'?value:text(value,key);
  }
  return next;
}
/** Beoordeling kalendering: alleen bekende velden; de sondering moet in het project zitten. */
function drivingPatch(input: unknown, patch: unknown, ctx: ProjectContext) {
  const base = input as DrivingInput, p = object(patch, "Invoer");
  keys(p, Object.keys(defaultDrivingInput(ctx)));
  const next = { ...base, ...p } as DrivingInput;
  if (!Array.isArray(next.rows)) throw new Error("rows moet een lijst zijn");
  const result = computeDriving(next, ctx);
  if (!result.ok && !result.pending) throw new Error(result.error ?? "Ongeldige invoer");
  return next;
}
/**
 * De andere modules (trekpaal, fundering op staal, grondkering) controleren hun invoer zelf bij het rekenen. Hier: alleen
 * velden die de module kent of die al in de invoer staan, met hetzelfde soort waarde. `null` haalt een veld weg.
 */
const OWN_FIELDS: Record<string, readonly string[]> = {
  'tension-pile': ['interpretationOverrides', 'excavationNap', 'ocr', 'tensionTopNap', 'soil', 'group', 'table'],
  'spread-foundation': ['vMinDKn', 'zeManualM', 'vGRepKn', 'hGRepKn', 'hQRepKn', 'mGRepKnm', 'mQRepKnm'],
  'sheet-pile-wall': ['eiFactor', 'gammaWater', 'corrosion', 'cptIdLow', 'layerMinThicknessM', 'extraSupports', 'phases', 'cur', 'extraChecks', 'profileHigh', 'profileLow', 'loads'],
};
function plainPatch(moduleId: string, input: unknown, patch: unknown, ctx: ProjectContext) {
  const fields = object(patch, 'Invoerpatch'), next = structuredClone(object(input, 'Berekeningsinvoer'));
  const known = object(getCalcCore(moduleId)!.defaultInput(ctx), 'Invoer'), optional = OWN_FIELDS[moduleId];
  keys(fields, [...new Set([...Object.keys(known), ...Object.keys(next), ...optional])]);
  const kind = (v: unknown) => Array.isArray(v) ? 'list' : v === null ? 'null' : typeof v;
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'cptId') {
      if (value !== null && !ctx.cpts.has(text(value, key))) throw new Error('Sondering ontbreekt in het actieve project');
    } else if (value === null) {
      if (key in known) throw new Error(`${key} mag niet leeg zijn`);
      delete next[key]; continue;
    } else {
      if (typeof value === 'number') number(value, key);
      const now = next[key] ?? known[key];
      if (now !== undefined && now !== null && kind(now) !== kind(value)) throw new Error(`Ongeldig veld: ${key}`);
    }
    next[key] = value;
  }
  return next;
}

/** Nieuwe invoer van een berekening: `patch` over `input`, met controle. De AI-koppeling, de opdrachten en het scherm delen dit. */
export function calculationPatch(moduleId:string,input:unknown,patch:unknown,ctx:ProjectContext):unknown {
  if(moduleId==='pile-bearing-capacity')return pilePatch(input,patch,ctx);
  if(moduleId==='laterally-loaded-pile')return lateralPatch(input,patch);
  if(moduleId==='foundation-advice')return advicePatch(input,patch);
  if(moduleId==='driving-assessment')return drivingPatch(input,patch,ctx);
  if(moduleId in OWN_FIELDS)return plainPatch(moduleId,input,patch,ctx);
  throw new Error('Rekenmodule niet beschikbaar');
}
