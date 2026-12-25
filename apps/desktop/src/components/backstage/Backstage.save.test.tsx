import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Blob as NodeBlob } from "node:buffer";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import Backstage from "./Backstage";
import DocumentBar from "../DocumentBar";
import TitleBar from "../TitleBar";
import { parseProjectFile } from "../../types/projectFile";
import { said, startTestScreen, stubWasm } from "../../module/testScreen";
import { flush } from "../../module/screen";
import { newProjectDocument, useCptStore } from "../../store/useCptStore";

// Of dit de app is, staat vast zodra de modules geladen zijn.
vi.hoisted(()=>{(globalThis as Record<string,unknown>).__TAURI_INTERNALS__={};});
vi.mock("../../utils/platform",()=>({IS_TAURI:true,files:{pickAndRead:vi.fn()}}));
vi.mock("@tauri-apps/api/core",()=>({invoke:vi.fn(async()=>null)}));
vi.mock("@tauri-apps/plugin-dialog",()=>({save:vi.fn()}));
vi.mock("@tauri-apps/api/window",()=>({getCurrentWindow:()=>({isMaximized:async()=>false,onResized:async()=>()=>{}})}));
vi.mock("@tauri-apps/api/app",()=>({getVersion:async()=>"test"}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string,fallback?:unknown)=>typeof fallback === "string"?fallback:key})}));
vi.mock("../../hooks/useRecentFiles",()=>({useRecentFiles:()=>({recentFiles:[],removeRecentFile:vi.fn(),clearRecentFiles:vi.fn()})}));
const close=vi.fn();
beforeEach(async()=>{
  vi.useFakeTimers({toFake:["setTimeout","clearTimeout"]});vi.clearAllMocks();
  vi.stubGlobal("Blob",NodeBlob);vi.spyOn(window,"alert").mockImplementation(()=>{});
  vi.mocked(save).mockResolvedValue("C:\\projecten\\Opgeslagen project.ifcx");
  vi.mocked(invoke).mockImplementation(async(_command,args)=>{const {path,ours}=args as {path:string;ours:string};return {path,opened:{path,text:ours,base:ours},merged:false};});
  stubWasm();await startTestScreen();newProjectDocument();
});
afterEach(()=>{cleanup();vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
function view(open=true){render(<><DocumentBar/>{!open&&<TitleBar/>}<Backstage open={open} onClose={close} onOpenSettings={()=>{}}/></>);}
/** Wat het laatst naar het bestand ging. */
function saved(){const args=vi.mocked(invoke).mock.calls.filter(([name])=>name==="document_save").pop()![1] as {path:string;ours:string};return {path:args.path,project:parseProjectFile(args.ours).project};}
/** Tot het opslaan klaar is. */
const settled=async()=>{for(let i=0;i<20;i++){await flush();await new Promise((done)=>setImmediate(done));}};
async function clickSave(){await act(async()=>{fireEvent.click(screen.getByRole("button",{name:/^save(?:Ctrl\+S)?$/}));await settled();});}

it("toont de gekozen projectnaam direct in de tab en bewaart die in het bestand",async()=>{
  view();await clickSave();
  expect(screen.getByText("Opgeslagen project")).toBeInTheDocument();
  expect(saved()).toMatchObject({path:"C:\\projecten\\Opgeslagen project.ifcx",project:{title:"Opgeslagen project"}});
  expect(useCptStore.getState().documents[0]).toMatchObject({title:"Opgeslagen project",path:"C:\\projecten\\Opgeslagen project.ifcx",meta:{title:"Opgeslagen project"}});
});
it("houdt de oorspronkelijke naam bij een schrijffout",async()=>{
  vi.mocked(invoke).mockRejectedValue(new Error("Geen schrijfrechten"));
  vi.spyOn(console,"error").mockImplementation(()=>{});
  view();await clickSave();
  expect(screen.getByText("Nieuw project")).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  expect(window.alert).toHaveBeenCalledWith(expect.stringContaining("Opslaan mislukt"));
});
it("slaat het oorspronkelijke project op als tijdens de bestandskeuze een ander tabblad actief wordt",async()=>{
  useCptStore.getState().setProjectMeta({title:"Eerste project",project_number:"E1"});
  const first=useCptStore.getState().activeDocId!;
  let finish!:(value:string)=>void;
  vi.mocked(save).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  view();fireEvent.click(screen.getByRole("button",{name:/^save(?:Ctrl\+S)?$/}));
  await act(settled);
  act(()=>{newProjectDocument();useCptStore.getState().setProjectMeta({title:"Tweede project",project_number:"E2"});});
  await act(async()=>{finish("C:\\projecten\\Eerste opgeslagen.ifcx");await settled();});
  expect(saved()).toMatchObject({project:{title:"Eerste opgeslagen",project_number:"E1"}});
  expect(useCptStore.getState().documents.find(d=>d.id===first)?.title).toBe("Eerste opgeslagen");
  expect(useCptStore.getState().projectMeta.title).toBe("Tweede project");
});
it("slaat met de knop bovenin en Ctrl+S op in hetzelfde bestand, zonder opnieuw te vragen",async()=>{
  view(false);await clickSave();
  expect(screen.getByText("Opgeslagen project")).toBeInTheDocument();
  act(()=>useCptStore.getState().setProjectMeta({title:"Andere titel"}));
  await act(async()=>{fireEvent.keyDown(window,{key:"s",ctrlKey:true});await settled();});
  expect(save).toHaveBeenCalledTimes(1);
  expect(saved()).toMatchObject({path:"C:\\projecten\\Opgeslagen project.ifcx",project:{title:"Andere titel"}});
  vi.mocked(save).mockResolvedValue("C:\\projecten\\Opnieuw opgeslagen.ifcx");
  await act(async()=>{fireEvent.keyDown(window,{key:"S",ctrlKey:true,shiftKey:true});await settled();});
  expect(save).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Opnieuw opgeslagen")).toBeInTheDocument();
});
it("zegt het als iemand anders het bestand ook wijzigde",async()=>{
  vi.mocked(invoke).mockImplementation(async(_command,args)=>({path:"x.ifcx",opened:{path:"x.ifcx",text:"",base:(args as {ours:string}).ours},merged:true}));
  view();await clickSave();
  expect(said).toEqual([expect.stringContaining("Someone else changed this file too")]);
});
