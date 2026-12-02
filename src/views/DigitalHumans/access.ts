import { computed } from 'vue';
import { useAgentOpsStore } from '@/pinia/agentOps';
import { agentWorkData } from '@/pinia/agentWork';
import { currentWechatEnterpriseId } from '@/pinia/dataEmployeeSkills';
import { useDigitalHumans } from '@/pinia/digitalHumans';
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { menuEdition, now, type Design } from './model';
export function useMyHumans(){
  const work=agentWorkData(),store=useDigitalHumans(),ops=useAgentOpsStore();
  const customer=computed(()=>ops.customers.find(c=>c.id===currentWechatEnterpriseId)!);
  const mine=computed(()=>store.list.filter(r=>r.cid===customer.value.cid && r.owner===workspaceUser() && work.projects.some(p=>p.id===r.draft.projectId)));
  const installed=computed(()=>store.list.filter(r=>r.cid===customer.value.cid && r.draft.projectId===work.currentProjectId &&
    menuEdition(r,workspaceUser())));
  const chat=computed<Design|undefined>(()=>{
    const p=work.projects.find(row=>row.id===work.currentProjectId);
    return p && {name:'项目对话数字人',projectId:p.id,projectName:p.name,company:customer.value.name,logo:'',color:'#196b62',sourceUrl:'',
      boards:[],skills:[],total:p.total,risk:p.risk,asOf:now()};
  });
  const installedEdition=(r:(typeof store.list)[number])=>menuEdition(r,workspaceUser());
  return {work,store,customer,mine,installed,installedEdition,chat};
}
