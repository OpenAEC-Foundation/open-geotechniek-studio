import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Blob as NodeBlob } from "node:buffer";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import Backstage from "./Backstage";
import DocumentBar from "../DocumentBar";
import TitleBar from "../TitleBar";
import { parseProjectFile } from "../../types/projectFile";
import { newProjectDocument, openProjectFromContent, useCptStore } from "../../store/useCptStore";

const runtime=vi.hoisted(()=>({desktop:true}));
vi.mock("../../utils/platform",()=>({get IS_TAURI(){return runtime.desktop;},files:{pickAndRead:vi.fn()}}));
vi.mock("@tauri-apps/api/core",()=>({invoke:vi.fn(async()=>null)}));
vi.mock("@tauri-apps/plugin-dialog",()=>({save:vi.fn()}));
vi.mock("@tauri-apps/api/window",()=>({getCurrentWindow:()=>({isMaximized:async()=>false,onResized:async()=>()=>{}})}));
vi.mock("@tauri-apps/api/app",()=>({getVersion:async()=>"test"}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string,fallback?:unknown)=>typeof fallback === "string"?fallback:key})}));
vi.mock("../../hooks/useRecentFiles",()=>({useRecentFiles:()=>({recentFiles:[],removeRecentFile:vi.fn(),clearRecentFiles:vi.fn()})}));
let written="";
const close=vi.fn();
beforeEach(()=>{
  vi.useFakeTimers();vi.clearAllMocks();runtime.desktop=true;written="";
  vi.stubGlobal("Blob",NodeBlob);vi.spyOn(window,"alert").mockImplementation(()=>{});
  vi.mocked(save).mockResolvedValue("C:\\projecten\\Opgeslagen project.ifcx");
  vi.mocked(invoke).mockImplementation(async(_command,args)=>{const {path,ours}=args as {path:string;ours:string};return {opened:{path,text:ours,base:ours},merged:false};});
  vi.stubGlobal("showSaveFilePicker",vi.fn(async()=>({name:"Browserproject.ifcx",createWritable:async()=>({write:async(blob:Blob)=>{written=await blob.text();},close:async()=>{}})})));
  useCptStore.setState({documents:[],activeDocId:null,cpts:new Map(),activeCptId:null});newProjectDocument();
});
afterEach(()=>{cleanup();vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
function view(open=true){render(<><DocumentBar/>{!open&&<TitleBar/>}<Backstage open={open} onClose={close} onOpenSettings={()=>{}}/></>);}
/** Wat het laatst naar het bestand ging. */
function saved(){const args=vi.mocked(invoke).mock.calls.filter(([name])=>name==="document_save").pop()![1] as {path:string;ours:string};return {path:args.path,project:parseProjectFile(args.ours).project};}
async function clickSave(){await act(async()=>fireEvent.click(screen.getByRole("button",{name:/^save(?:Ctrl\+S)?$/})));}

it("toont de gekozen projectnaam direct in de tab en bewaart die in het bestand",async()=>{
  view();await clickSave();
  expect(screen.getByText("Opgeslagen project")).toBeInTheDocument();
  expect(saved()).toMatchObject({path:"C:\\projecten\\Opgeslagen project.ifcx",project:{title:"Opgeslagen project"}});
  expect(useCptStore.getState().documents[0]).toMatchObject({title:"Opgeslagen project",path:"C:\\projecten\\Opgeslagen project.ifcx",meta:{title:"Opgeslagen project"}});
});
it("neemt ook de daadwerkelijk gekozen bestandsnaam uit de browser over",async()=>{
  runtime.desktop=false;view();await clickSave();
  expect(screen.getByText("Browserproject")).toBeInTheDocument();
  expect(parseProjectFile(written).project.title).toBe("Browserproject");
  await act(async()=>{await openProjectFromContent(written,"Browserproject.ifcx");});
  expect(useCptStore.getState().projectMeta.title).toBe("Browserproject");
});
it("verandert de tab niet en sluit het menu niet bij annuleren",async()=>{
  runtime.desktop=false;
  vi.stubGlobal("showSaveFilePicker",vi.fn(async()=>{throw new DOMException("Geannuleerd","AbortError");}));
  view();await clickSave();
  expect(screen.getByText("Nieuw project")).toBeInTheDocument();expect(written).toBe("");expect(close).not.toHaveBeenCalled();
});
it("slaat ook zonder bestandskiezer een project met dezelfde tabnaam op",async()=>{
  runtime.desktop=false;
  vi.stubGlobal("showSaveFilePicker",undefined);
  let downloaded: Blob | undefined;
  vi.spyOn(URL,"createObjectURL").mockImplementation(blob=>{downloaded=blob as Blob;return "blob:project";});
  vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
  view();await clickSave();
  expect(parseProjectFile(await downloaded!.text()).project.title).toBe("Nieuw project");
  expect(screen.getByText("Nieuw project")).toBeInTheDocument();
  expect(close).toHaveBeenCalled();
});
it("houdt de oorspronkelijke naam bij een schrijffout",async()=>{
  vi.mocked(invoke).mockRejectedValueOnce(new Error("Geen schrijfrechten"));
  vi.spyOn(console,"error").mockImplementation(()=>{});
  view();await clickSave();
  expect(screen.getByText("Nieuw project")).toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  expect(window.alert).toHaveBeenCalledWith(expect.stringContaining("Opslaan mislukt"));
});
it("meldt een browser-schrijffout zonder downloadfallback of hernoemen",async()=>{
  runtime.desktop=false;
  vi.stubGlobal("showSaveFilePicker",vi.fn(async()=>({name:"Andere naam.ifcx",createWritable:async()=>({write:async()=>{throw new Error("Schijf vol");},close:async()=>{}})})));
  const download=vi.spyOn(URL,"createObjectURL");
  vi.spyOn(console,"error").mockImplementation(()=>{});
  view();await clickSave();
  expect(screen.getByText("Nieuw project")).toBeInTheDocument();
  expect(download).not.toHaveBeenCalled();expect(close).not.toHaveBeenCalled();
  expect(window.alert).toHaveBeenCalledWith(expect.stringContaining("Opslaan mislukt"));
});
it("slaat het oorspronkelijke project op als tijdens de bestandskeuze een ander tabblad actief wordt",async()=>{
  useCptStore.getState().setProjectMeta({title:"Eerste project",project_number:"E1"});
  const first=useCptStore.getState().activeDocId!;
  let finish!:(value:string)=>void;
  vi.mocked(save).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  view();fireEvent.click(screen.getByRole("button",{name:/^save(?:Ctrl\+S)?$/}));
  act(()=>{newProjectDocument();useCptStore.getState().setProjectMeta({title:"Tweede project",project_number:"E2"});});
  await act(async()=>finish("C:\\projecten\\Eerste opgeslagen.ifcx"));
  expect(saved()).toMatchObject({project:{title:"Eerste opgeslagen",project_number:"E1"}});
  expect(useCptStore.getState().documents.find(d=>d.id===first)?.title).toBe("Eerste opgeslagen");
  expect(useCptStore.getState().projectMeta.title).toBe("Tweede project");
});
it("slaat met de knop bovenin en Ctrl+S op in hetzelfde bestand, zonder opnieuw te vragen",async()=>{
  view(false);await clickSave();
  expect(screen.getByText("Opgeslagen project")).toBeInTheDocument();
  act(()=>useCptStore.getState().setProjectMeta({title:"Andere titel"}));
  await act(async()=>fireEvent.keyDown(window,{key:"s",ctrlKey:true}));
  expect(save).toHaveBeenCalledTimes(1);
  expect(saved()).toMatchObject({path:"C:\\projecten\\Opgeslagen project.ifcx",project:{title:"Andere titel"}});
  vi.mocked(save).mockResolvedValue("C:\\projecten\\Opnieuw opgeslagen.ifcx");
  await act(async()=>fireEvent.keyDown(window,{key:"S",ctrlKey:true,shiftKey:true}));
  expect(save).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Opnieuw opgeslagen")).toBeInTheDocument();
});
it("zegt het als iemand anders het bestand ook wijzigde",async()=>{
  vi.mocked(invoke).mockImplementation(async(_command,args)=>({opened:{path:"x.ifcx",text:"",base:(args as {ours:string}).ours},merged:true}));
  view();await clickSave();
  expect(window.alert).toHaveBeenCalledWith(expect.stringContaining("Iemand anders wijzigde"));
});
