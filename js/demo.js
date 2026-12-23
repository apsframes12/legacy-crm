// Demo mode: open the app with ?demo to click around with fake data.
// It never talks to the real database.
// fake supabase for jsdom tests
(function(){
const role='admin';
function makeMock(role){
  const iso = n => { const d=new Date(); d.setDate(d.getDate()+n); return d.toISOString().slice(0,10); };
  const U='00000000-0000-0000-0000-000000000001', H='00000000-0000-0000-0000-000000000003';
  const db = {
    profiles:[{id:U,full_name:'Demo Agent',email:'demo@example.com',role:'admin',can_view_finances:true,can_view_private:true,created_at:'1'},{id:H,full_name:'Demo Intern',email:'intern@example.com',role:'intern',can_view_finances:false,can_view_private:false,created_at:'2'}],
    schools:[{id:'s1',name:'Texas State',kind:'college'},{id:'s2',name:'SMU',kind:'college'},{id:'s3',name:'Baylor',kind:'college'},{id:'s4',name:'Lakeview HS',kind:'high_school'}],
    athletes:[],portal_entries:[],recruiting:[],contacts:[],updates:[],tasks:[],key_dates:[],alerts:[],deals:[],
    athlete_private:[], inbox:[]
  };
  const S=n=>{let s=db.schools.find(x=>x.name===n);if(!s){s={id:'s'+db.schools.length+1,name:n,kind:/HS$/.test(n)?'high_school':'college'};db.schools.push(s);}return s.id;};
  const ago=d=>new Date(Date.now()-d*864e5).toISOString();
  const PL=[['Marcus','Vale','college','CB','Texas State',2,null,'4',72,186,'Killeen, TX',U,3,false],['Jalen','Ortiz','college','WR','North Texas',1,null,'11',71,178,'Mesquite, TX',U,9,false],['Terrence','Hale','college','DL','Sam Houston',2,null,'92',75,288,'Beaumont, TX',U,1,false],['Cam','Whitfield','college','QB','UTSA',2,null,'7',74,209,'Round Rock, TX',U,17,false],['Darius','Pope','college','S','Tulane',1,null,'21',73,198,'Baton Rouge, LA',H,5,false],['Isaiah','Brandt','college','OL','Rice',3,null,'68',77,304,'Katy, TX',U,21,false],['Kofi','Mensah','college','LB','Louisiana Tech',1,null,'44',74,232,'Plano, TX',U,2,false],['Tre','Lawson','high_school','RB','Lakeview HS',null,2027,'2',70,192,'Frisco, TX',U,4,true],['Eli','Navarro','high_school','ATH','Cedar Ridge HS',null,2028,'9',73,175,'McKinney, TX',H,15,true],['Jordan','Reece','high_school','WR','Lakeview HS',null,2027,'13',74,181,'Frisco, TX',U,6,true]];
  PL.forEach((x,i)=>db.athletes.push({id:'a'+i,first_name:x[0],last_name:x[1],level:x[2],position:x[3],current_school_id:S(x[4]),eligibility_left:x[5],grad_year:x[6],jersey_number:x[7],height_inches:x[8],weight_lbs:x[9],hometown:x[10],primary_agent_id:x[11],last_contacted_at:ago(x[12]),contact_every_days:14,is_minor:x[13],is_sample:true}));
  const id=l=>db.athletes.find(a=>a.last_name===l).id;
  [['Vale','entered',6,null,true],['Ortiz','visiting',12,null,true],['Hale','committed',20,'Baylor',false],['Whitfield','considering',null,null,false],['Pope','entered',3,null,true],['Brandt','considering',null,null,false],['Mensah','committed',25,'Arkansas',true]].forEach((p,i)=>db.portal_entries.push({id:'p'+i,athlete_id:id(p[0]),stage:p[1],entered_on:p[2]==null?null:iso(-p[2]),committed_school_id:p[3]?S(p[3]):null,announcement_posted:p[4],created_at:'1'}));
  [['Vale','SMU','official_visit',4,'DB coach'],['Vale','Kansas State','offer',null,'Recruiting coordinator'],['Vale','Houston','contact',null,'DC'],['Ortiz','Houston','official_visit',1,'WR coach'],['Ortiz','Arkansas','official_visit',8,'OC'],['Hale','Baylor','committed',null,'DL coach'],['Whitfield','Tulsa','interest',null,'QB coach'],['Pope','Ole Miss','contact',null,'Safeties coach'],['Pope','Memphis','official_visit',9,'DC'],['Mensah','Arkansas','committed',null,'LB coach'],['Lawson','Baylor','offer',null,'RB coach'],['Lawson','SMU','offer',null,'RB coach'],['Lawson','North Texas','offer',null,'OC'],['Lawson','Texas State','unofficial_visit',17,'Recruiting coordinator'],['Navarro','Houston','contact',null,'WR coach'],['Reece','Kansas State','committed',null,'WR coach']].forEach((r,i)=>{db.recruiting.push({id:'r'+i,athlete_id:id(r[0]),school_id:S(r[1]),stage:r[2],visit_date:r[3]==null?null:iso(r[3]),coach_name:r[4]});if(r[3]!=null)db.key_dates.push({id:'kv'+i,title:db.athletes.find(a=>a.last_name===r[0]).first_name+' '+r[0]+' visit · '+r[1],kind:'visit',starts_on:iso(r[3]),athlete_id:id(r[0])});});
  [['Vale','Northgate Fitness','nil','active',2500,11],['Ortiz','Blue Mesa BBQ','appearance','signed',800,40],['Ortiz','Ridgeline Apparel','social','negotiating',3000,null],['Hale','Crown Auto Group','endorsement','active',6000,24],['Mensah','Ridgeline Apparel','social','active',1800,60]].forEach((d,i)=>db.deals.push({id:'d'+i,athlete_id:id(d[0]),brand:d[1],kind:d[2],stage:d[3],value_cents:d[4]*100,end_date:d[5]==null?null:iso(d[5])}));
  [['Vale','Renee Vale','Mother','(555) 201-4410'],['Ortiz','Carlos Ortiz','Father','(555) 410-9921'],['Lawson','Angela Lawson','Mother','(555) 562-9001']].forEach((c,i)=>db.contacts.push({id:'c'+i,athlete_id:id(c[0]),name:c[1],relationship:c[2],phone:c[3]}));
  [['Vale','assistant','recruiting','SMU set the official visit. They want updated film before he arrives.',5],['Hale','quick_update','portal','Committed to Baylor. Family likes the DL coach.',30],['Ortiz','manual','deal','Ridgeline came back at $2,400 for 6 posts. We asked for $3,000.',22],['Lawson','manual','recruiting','North Texas offered. That makes three.',52],['Mensah','manual','media','Commitment post did well. Ridgeline wants a second round.',120],['Whitfield','manual','portal','Torn. Wants to see if the new OC keeps him as QB1.',400]].forEach((u,i)=>db.updates.push({id:'u'+i,athlete_id:id(u[0]),author_id:U,source:u[1],category:u[2],body:u[3],created_at:new Date(Date.now()-u[4]*36e5).toISOString()}));
  db.updates.sort((a,b)=>b.created_at.localeCompare(a.created_at));
  [['Cut film for SMU','Vale',H,-1,'high'],['Post Baylor commitment graphic','Hale',U,0,'high'],['Call Cam\'s dad about portal timing','Whitfield',U,1,'normal'],['Send Ridgeline counteroffer','Ortiz',U,2,'normal']].forEach((t,i)=>db.tasks.push({id:'t'+i,title:t[0],athlete_id:id(t[1]),assigned_to:t[2],due_date:iso(t[3]),priority:t[4],stage:'todo'}));
  db.key_dates.push({id:'k1',title:'Winter transfer portal window (sample dates)',kind:'portal_window',starts_on:iso(10),ends_on:iso(24)});
  db.alerts.push({id:'al1',kind:'no_contact',severity:'warning',message:'No contact with Isaiah Brandt in 21 days',link_path:'/athletes/'+id('Brandt'),user_id:null,dismissed_at:null,created_at:'1'});
  const log=[];
  function qb(table){
    let rows=db[table]||[], op='select', payload=null, single=false, filters=[];
    const api={
      select(){return api}, order(){return api}, limit(){return api},
      is(c,v){filters.push(r=>r[c]==v);return api}, eq(c,v){filters.push(r=>r[c]==v);return api},
      maybeSingle(){single='maybe';return api}, single(){single=true;return api},
      insert(p){op='insert';payload=p;return api}, update(p){op='update';payload=p;return api}, upsert(p){op='upsert';payload=p;return api},
      then(res,rej){
        let data;
        if(op==='select'){ data=rows.filter(r=>filters.every(f=>f(r))); if(single) data=data[0]||null; }
        else if(op==='insert'||op==='upsert'){ const arr=[].concat(payload).map(p=>({id:'new'+Math.random().toString(36).slice(2,8),created_at:new Date().toISOString(),...p})); db[table]=(db[table]||[]).concat(arr); log.push([op,table,payload]); data=single?arr[0]:arr; }
        else { const hit=rows.filter(r=>filters.every(f=>f(r))); hit.forEach(r=>Object.assign(r,payload)); log.push([op,table,payload]); data=hit; }
        return Promise.resolve({data,error:null}).then(res,rej);
      }
    };
    return api;
  }
  let cb;
  return { log, db,
    createClient(){ return {
      from:qb,
      rpc(name){ log.push(['rpc',name]); return Promise.resolve({data: name==='deals_overview'?db.deals.map(({value_cents,...d})=>d):1, error:null}); },
      auth:{ onAuthStateChange(f){cb=f; const who=new URLSearchParams(location.search).get('demo')==='intern'?H:U; setTimeout(()=>f('INITIAL_SESSION', {user:{id:who}}),0); return {data:{subscription:{}}}}, signOut(){location.search='';return Promise.resolve({})},
        signInWithPassword(){return Promise.resolve({error:{message:'Invalid login credentials'}})} }
    }; } };
}
window.supabase = makeMock(role);
})();
