import {$,esc,kv} from './common.js';
import {drawerController,revealChange} from './motion-controller.js';

const dialog=$('#context-drawer');
const show=drawerController(dialog);

export function inspect(item,trigger){
 const content=$('#context-content');
 content.innerHTML='<header><h2 id="context-title">'+esc(item.title)+'</h2>'+
  '<form method="dialog"><button class="details-button" autofocus>Tutup</button></form></header>'+
  (item.description?'<p class="muted">'+esc(item.description)+'</p>':'')+kv(item.items||[]);
 show(trigger);
}

export function selectFlowStage(stage,{animate=true}={}){
 const board=stage.closest('[data-flow-board]');
 board.querySelectorAll('[data-flow-stage]').forEach(button=>button.setAttribute('aria-pressed',String(button===stage)));
 const detail=board.querySelector('[data-flow-detail]');
 detail.querySelector('small').textContent=stage.dataset.name;
 detail.querySelector('strong').textContent=stage.dataset.value;
 detail.querySelector('.flow-basis').textContent=stage.dataset.basis;
 if(animate)revealChange(detail);
}

export function handleInspection(event){
 const trigger=event.target.closest('[data-inspect]');
 if(trigger){
  inspect(JSON.parse(trigger.dataset.inspect),trigger);
  return true;
 }
 const stage=event.target.closest('[data-flow-stage]');
 if(!stage||stage.getAttribute('aria-pressed')==='true')return !!stage;
 selectFlowStage(stage);
 return true;
}
