import {defineStore} from 'pinia';
import {ref,watch} from 'vue';
export interface ProjectTaskCompletion {id:string;projectId:string;runId?:string;status?:string}
export const useProjectTaskNotices=defineStore('projectTaskNotices',()=>{
  const seen=ref<Record<string,string>>({}),reads=ref<Record<string,string>>({}),unread=ref<Record<string,{projectId:string;runId:string}>>({}),initialized=ref(false);
  const key='iovagent-project-task-notices-v1:v21:'+encodeURIComponent(localStorage.getItem('iovagent_login_user')||'local');
  try{const value=JSON.parse(localStorage.getItem(key)||'null');if(value){seen.value=value.seen||{};reads.value=value.reads||{};unread.value=value.unread||{};initialized.value=!!value.initialized;}}catch{/* Start with the existing task snapshot when saved notices are unavailable. */}
  watch([seen,reads,unread,initialized],()=>{try{localStorage.setItem(key,JSON.stringify({seen:seen.value,reads:reads.value,unread:unread.value,initialized:initialized.value}));}catch{/* Keep notices usable in the current session. */}},{deep:true});
  function observe(tasks:ProjectTaskCompletion[],baseline=false){
    const ids=new Set(tasks.map(t=>t.id));
    for(const id of Object.keys(unread.value))if(!ids.has(id))delete unread.value[id];
    for(const task of tasks){
      if(!task.projectId||!task.runId||!['complete','partial','completed'].includes(task.status||''))continue;
      if(seen.value[task.id]===task.runId)continue;
      if(initialized.value&&!baseline&&reads.value[task.id]!==task.runId)unread.value[task.id]={projectId:task.projectId,runId:task.runId};
      seen.value[task.id]=task.runId;
    }
    initialized.value=true;
  }
  function markRead(id:string,runId?:string){if(!runId||unread.value[id]?.runId===runId)delete unread.value[id];if(runId)reads.value[id]=runId;}
  const count=(projectId:string)=>Object.values(unread.value).filter(n=>n.projectId===projectId).length;
  return {observe,markRead,count};
});
