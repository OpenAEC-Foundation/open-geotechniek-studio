import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Blob as NodeBlob } from "node:buffer";
import Backstage from "./Backstage";
import DocumentBar from "../DocumentBar";
import TitleBar from "../TitleBar";
import { parseProjectFile } from "../../types/projectFile";
import { startTestScreen, stubWasm } from "../../module/testScreen";
import { flush } from "../../module/screen";
import { newProjectDocument, openProjectFromContent, useCptStore } from "../../store/useCptStore";

vi.mock("../../utils/platform",()=>({IS_TAURI:false,files:{pickAndRead:vi.fn()}}));
vi.mock("@tauri-apps/api/core",()=>({invoke:vi.fn(async()=>null)}));
vi.mock("@tauri-apps/plugin-dialog",()=>({save:vi.fn()}));
vi.mock("@tauri-apps/api/window",()=>({getCurrentWindow:()=>({isMaximized:async()=>false,onResized:async()=>()=>{}})}));
vi.mock("@tauri-apps/api/app",()=>({getVersion:async()=>"test"}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(key:string,fallback?:unknown)=>typeof fallback === "string"?fallback:key})}));
vi.mock("../../hooks/useRecentFiles",()=>({useRecentFiles:()=>({recentFiles:[],removeRecentFile:vi.fn(),clearRecentFiles:vi.fn()})}));
let written="";
const close=vi.fn();
beforeEach(async()=>{
  vi.useFakeTimers({toFake:["setTimeout","clearTimeout"]});vi.clearAllMocks();written="";
  vi.stubGlobal("Blob",NodeBlob);vi.spyOn(window,"alert").mockImplementation(()=>{});
  vi.stubGlobal("showSaveFilePicker",vi.fn(async()=>({name:"Browserproject.ifcx",createWritable:async()=>({write:async(blob:Blob)=>{written=await blob.text();},close:async()=>{}})})));
  stubWasm();await startTestScreen();newProjectDocument();
});
afterEach(()=>{cleanup();vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
function view(open=true){render(<><DocumentBar/>{!open&&<TitleBar/>}<Backstage open={open} onClose={close} onOpenSettings={()=>{}}/></>);}
/** Tot het opslaan klaar is. */
const settled=async()=>{for(let i=0;i<20;i++){await flush();await new Promise((done)=>setImmediate(done));}};
async function clickSave(){await act(async()=>{fireEvent.click(screen.getByRole("button",{name:/^save(?:Ctrl\+S)?$/}));await settled();});}

it("neemt ook de daadwerkelijk gekozen bestandsnaam uit de browser over",async()=>{
  view();await clickSave();
  expect(screen.getByText("Browserproject")).toBeInTheDocument();
  expect(parseProjectFile(written).project.title).toBe("Browserproject");
  await act(async()=>{await openProjectFromContent(written,"Browserproject.ifcx");});
  expect(useCptStore.getState().projectMeta.title).toBe("Browserproject");
});
it("verandert de tab niet en sluit het menu niet bij annuleren",async()=>{
  vi.stubGlobal("showSaveFilePicker",vi.fn(async()=>{throw new DOMException("Geannuleerd","AbortError");}));
  view();await clickSave();
  expect(screen.getByText("Nieuw project")).toBeInTheDocument();expect(written).toBe("");expect(close).not.toHaveBeenCalled();
});
it("slaat ook zonder bestandskiezer een project met dezelfde tabnaam op",async()=>{
  vi.stubGlobal("showSaveFilePicker",undefined);
  let downloaded: Blob | undefined;
  vi.spyOn(URL,"createObjectURL").mockImplementation(blob=>{downloaded=blob as Blob;return "blob:project";});
  vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
  view();await clickSave();
  expect(parseProjectFile(await downloaded!.text()).project.title).toBe("Nieuw project");
  expect(screen.getByText("Nieuw project")).toBeInTheDocument();
  expect(close).toHaveBeenCalled();
});
it("meldt een browser-schrijffout zonder downloadfallback of hernoemen",async()=>{
  vi.stubGlobal("showSaveFilePicker",vi.fn(async()=>({name:"Andere naam.ifcx",createWritable:async()=>({write:async()=>{throw new Error("Schijf vol");},close:async()=>{}})})));
  const download=vi.spyOn(URL,"createObjectURL");
  vi.spyOn(console,"error").mockImplementation(()=>{});
  view();await clickSave();
  expect(screen.getByText("Nieuw project")).toBeInTheDocument();
  expect(download).not.toHaveBeenCalled();expect(close).not.toHaveBeenCalled();
  expect(window.alert).toHaveBeenCalledWith(expect.stringContaining("Opslaan mislukt"));
});
