import {monitoringConfig} from './views/Phase1/configBridge';
import { createApp } from 'vue';
import { createPinia } from 'pinia';

import App from './App.vue';
import { useAgentDailyTasks } from './pinia/agentDailyTasks';
import { useTransportV2 } from './pinia/transportV2';
import { agentWorkData } from './pinia/agentWork';
import { handleRouter } from './router';

import './styles/tailwind.css';
import './styles/dialogs.css';
import 'animate.css';
import './styles/version22.css';

async function bootstrap(_namespace = 'iovagent') {
  const app = createApp(App);
  const router = handleRouter([]);

  app.use(createPinia());
  const transport = useTransportV2();
  const storageKey = 'iovagent-v23-transport-1';
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.schema === 1 && Array.isArray(saved.state?.orders) && saved.state?.customer?.policy?.loadingMode) {
        const legacy=saved.state.places;
        saved.state.pois ||= transport.pois.map(p=>({...p,categories:[...p.categories]}));
        if(Array.isArray(legacy)) for(const p of legacy) if(!saved.state.pois.some((poi: {id:string;customerId:string})=>poi.id===p.id&&poi.customerId===p.customerId)) {
          const roles=saved.state.orders.flatMap((o: {nodes:{name:string;role:string}[]})=>o.nodes.filter(n=>n.name===p.name).map(n=>n.role));
          saved.state.pois.push({...p,count:0,categories:roles.includes('装货')?['装货地']:roles.includes('卸货')?['卸货地']:[]});
        }
        delete saved.state.places;transport.$patch(saved.state);
      }
    }
  } catch { transport.logs.unshift('本地演示记录读取失败，使用初始样例'); }
  transport.$subscribe((_mutation,state) => {
    try { localStorage.setItem(storageKey,JSON.stringify({schema:1,state})); }
    catch { /* Storage may be disabled; keep the current session usable. */ }
  }, { detached: true });
  transport.recoverAssessments();
  transport.customer.policy={...transport.basePolicy(''),...transport.customer.policy};
  for (const id of Object.keys(transport.projectCustomers)) { transport.projectPolicies[id] = { ...transport.basePolicy(id), ...transport.projectPolicies[id] }; }
  const work=agentWorkData();
  const projectsKey='iovagent-v23-projects-1';
  try { const raw=localStorage.getItem(projectsKey); if(raw) { const saved=JSON.parse(raw); if(Array.isArray(saved.projects)&&saved.projects.every((p: {id?:string;name?:string})=>p.id&&p.name)) {work.projects=saved.projects; if(saved.projects.some((p: {id:string})=>p.id===saved.currentProjectId)) work.currentProjectId=saved.currentProjectId; } } } catch { /* Keep demo defaults if local data is unavailable. */ }
  work.$subscribe((_mutation,state)=>{ try { localStorage.setItem(projectsKey,JSON.stringify({projects:state.projects,currentProjectId:state.currentProjectId})); } catch { /* The current session remains usable. */ } },{detached:true});
  for (const project of work.projects) transport.initializeProjectPolicy(project.id, transport.projectCustomers[project.id] || 'ent-demo');
  work.$subscribe(() => { for (const project of work.projects) transport.initializeProjectPolicy(project.id, transport.projectCustomers[project.id] || 'ent-demo'); }, { detached: true });
  const tasks = useAgentDailyTasks();
  try { const saved = JSON.parse(localStorage.getItem('iovagent-v23-tasks') || 'null'); if(Array.isArray(saved)) tasks.tasks=saved; } catch { /* retain usable defaults */ }
  for(const project of work.projects){transport.ensureAssessmentTasks(project.id);project.skillIds=[...(project.skillIds||[]).filter(id=>!id.startsWith('p1-')),...monitoringConfig(transport.effective(project.id)).selectedSkills];}
  tasks.$subscribe((_mutation,state)=>{try {localStorage.setItem('iovagent-v23-tasks',JSON.stringify(state.tasks));}catch{/* session remains usable */}}, {detached:true});
  app.use(router);
  app.mount('#app');
}

export { bootstrap };
