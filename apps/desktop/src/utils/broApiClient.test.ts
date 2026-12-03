import {afterEach,expect,it,vi} from 'vitest';
import {fetchBroCpts,fetchBroBores,fetchBroCptXml,fetchBroBoreXml} from './broApiClient';
import i18next from 'i18next';
const box={min_lat:51,min_lon:4,max_lat:52,max_lon:5};
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('detects a result-limit rejection even after a long XML namespace prelude',async()=>{
 const xml=`<response xmlns:test="https://example.org/${'namespace'.repeat(100)}"><rejectionReason>More than 2000 documents found</rejectionReason></response>`;
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:false,status:400,text:async()=>xml})));
 await expect(fetchBroCpts(box)).rejects.toThrow('OGS_BRO_RESULT_LIMIT');
});
it('does not confuse an XML namespace year with a result cap',async()=>{
 const xml='<response xmlns:sig="http://www.w3.org/2000/09/xmldsig#"><rejectionReason>Invalid area</rejectionReason></response>';
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:false,status:400,text:async()=>xml})));
 await expect(fetchBroCpts(box)).rejects.toThrow('BRO HTTP 400: Invalid area');
});
it.each([
 ['CPT search',()=>fetchBroCpts(box)],
 ['borehole search',()=>fetchBroBores(box)],
 ['CPT object',()=>fetchBroCptXml('CPT000000036564')],
 ['borehole object',()=>fetchBroBoreXml('BHR000000123456')],
] as const)('ends a stalled %s request with a translated timeout',async(_name,request)=>{
 await i18next.init({lng:'en',resources:{en:{map:{bro:{requestTimeout:'BRO timed out after {{seconds}} seconds. Retry.'}}}}});
 vi.useFakeTimers();
 vi.stubGlobal('fetch',vi.fn((_url,options:RequestInit)=>new Promise((_resolve,reject)=>{
  options.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
 })));
 const result=expect(request()).rejects.toThrow('BRO timed out after 10 seconds. Retry.');
 await vi.advanceTimersByTimeAsync(10000);
 await result;
 expect(vi.getTimerCount()).toBe(0);
});
it('keeps the timeout active while the response body is stalled',async()=>{
 await i18next.init({lng:'en',resources:{en:{map:{bro:{requestTimeout:'BRO timed out after {{seconds}} seconds. Retry.'}}}}});
 vi.useFakeTimers();
 vi.stubGlobal('fetch',vi.fn(async(_url,options:RequestInit)=>({ok:true,status:200,text:()=>new Promise((_resolve,reject)=>{
  options.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
 })})));
 const result=expect(fetchBroCptXml('CPT000000036564')).rejects.toThrow('BRO timed out after 10 seconds. Retry.');
 await vi.advanceTimersByTimeAsync(10000);
 await result;
 expect(vi.getTimerCount()).toBe(0);
});
