import { computed } from 'vue';
import { useAgentOpsStore } from '@/pinia/agentOps';
import { agentWorkData } from '@/pinia/agentWork';
import { currentWechatEnterpriseId } from '@/pinia/dataEmployeeSkills';
import { useDigitalHumans } from '@/pinia/digitalHumans';
import { workspaceUser } from '../AgentWork/projectWorkspace';
import { menuEdition } from './model';
export function useMyHumans(){
  const work=agentWorkData(),store=useDigitalHumans(),ops=useAgentOpsStore();
  const customer=computed(()=>ops.customers.find(c=>c.id===currentWechatEnterpriseId)!);
  const mine=computed(()=>store.list.filter(r=>r.cid===customer.value.cid && r.owner===workspaceUser() && work.projects.some(p=>p.id===r.draft.projectId)));
  const installed=computed(()=>store.list.filter(r=>r.cid===customer.value.cid && r.draft.projectId===work.currentProjectId &&
    menuEdition(r,workspaceUser())));
  return {work,store,customer,mine,installed};
}
