// Test instrumentation only. No account, remote data, or persistent browser storage.
(() => {
  const report = (event, data) => parent.postMessage({ test: 'geotechniek', event, ...data }, '*');
  const project = { header:{schema:'ifcgis-0.4'}, project:{title:'Sandbox BRO-project',client:'Synthetische test',location:'',author:'',project_number:'TEST',date:'2026-12-07'}, cpts:[{id:'CPT-SANDBOX',metadata:{source_file:'synthetic.gef',ground_level_nap:0},position:{x_rd:155000,y_rd:463000},points:Array.from({length:400},(_,i)=>({depth:i/20,qc:10,fs:0.1,rf:1}))}],bores:[],calculations:[] };
  const bytes = new TextEncoder().encode(JSON.stringify(project));
  const files = new Map([['project', {id:'project',name:'Sandbox.ifcgeo',version:4,readOnly:false,bytes}],['readonly', {id:'readonly',name:'Alleen-lezen.ifcgeo',version:2,readOnly:true,bytes}]]);
  const settings = new Map();
  let fail = false, copies = 0;
  const host = {
    taal:'nl',thema:'light',initialFileId:'project',
    async open(id) { const file=files.get(id); if(!file)throw new Error('Bestand ontbreekt');report('open',{id,version:file.version});return {...file,bytes:file.bytes.slice()}; },
    async list() { return [...files.values()].map(({id,name})=>({id,name,modified:'2026-12-07'})); },
    async save(bytes,options) {
      if(fail){fail=false;report('save-error',{message:'Synthetisch hostconflict'});throw new Error('Synthetisch hostconflict');}
      const previous=options.id?files.get(options.id):undefined;
      if(previous?.readOnly)throw new Error('Alleen-lezen');
      if(previous&&options.expectedVersion!==previous.version)throw new Error('Verkeerde expectedVersion');
      const file={id:previous?.id??'copy-'+(++copies),name:previous?.name??options.name,version:(previous?.version??0)+1,readOnly:false,bytes:bytes.slice()};
      files.set(file.id,file);
      const contents=JSON.parse(new TextDecoder().decode(bytes));
      report('saved',{options,id:file.id,name:file.name,version:file.version,project:contents.project?.title,cptCount:contents.cpts?.length});
      return {id:file.id,name:file.name,version:file.version};
    },
    settings:{async get(key){return settings.get(key);},async set(key,value){settings.set(key,value);},async delete(key){settings.delete(key);}},
  };
  if(!new URLSearchParams(location.search).has('late'))window.openaecHost=host;
  const check = (condition,message) => {if(!condition)throw new Error(message);};
  window.addEventListener('message', async e => {
    if(e.source!==parent||e.data?.test!=='geotechniek-command')return;
    try {
      const command=e.data.command;
      if(command==='ready'){window.openaecHost=host;window.dispatchEvent(new Event('openaec-host-ready'));return;}
      if(command==='save'){window.dispatchEvent(new Event('ogs:save-project'));return;}
      if(command==='saveAs'){window.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,shiftKey:true,bubbles:true}));return;}
      if(command==='open'){const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Bestand');button?.click();return;}
      if(command==='fail'){fail=true;report('next-save-will-fail',{});return;}
      if(command==='readonly'){host.initialFileId='readonly';window.openaecHost={...host};window.dispatchEvent(new Event('openaec-host-ready'));return;}
      if(command==='preferences'){window.openaecHost.taal='en';window.openaecHost.thema='dark';window.dispatchEvent(new Event('openaec-host-preferences'));report('preferences',{language:'en',theme:'dark'});return;}
      if(command==='check') {
        const api=window.__OPDS_APP__;check(api,'Missing __OPDS_APP__');
        const definitions=await api.definitions();check(definitions.length===11,'Wrong tool count');
        const before=await api.run('geotechniek_get_state');check(before.projectMeta.title==='Sandbox BRO-project','Initial project not loaded');
        const cpt=await api.run('geotechniek_get_cpt',{id:'CPT-SANDBOX',offset:200,limit:50});check(cpt.total===400&&cpt.points.length===50,'CPT pagination failed');
        await api.run('geotechniek_set_project_meta',{patch:{project_number:'ASSISTENT-OK'}});
        let refused=false;try{await api.run('geotechniek_save_project',{path:'/tmp/test.ifcgeo'});}catch(e){refused=String(e).includes('niet_in_browser:');}check(refused,'Filesystem write was not refused');
        report('checks-passed',{origin:location.origin,sandboxed:window.origin==='null',toolCount:definitions.length,project:before.projectMeta.title,cptPoints:cpt.total,pageSize:cpt.points.length,filesystemRefused:refused,projectNumber:(await api.run('geotechniek_get_state')).projectMeta.project_number});
      }
    } catch(error){report('failed',{message:String(error)});}
  });
})();
