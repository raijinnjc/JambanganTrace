import {$,esc,kv} from './common.js';

export function inspect(item){
 const dialog=$('#context-drawer');
 const content=$('#context-content');
 if(!dialog||!content)return;
 content.innerHTML='<div class="section-head"><h2 id="context-title">'+esc(item.title)+'</h2>'+
  '<form method="dialog"><button class="btn small" autofocus>Tutup</button></form></div>'+
  (item.description?'<p class="muted">'+esc(item.description)+'</p>':'')+kv(item.items||[]);
 if(!dialog.open)dialog.showModal();
}

export function handleInspection(event){
 const trigger=event.target.closest('[data-inspect]');
 if(trigger){
  inspect(JSON.parse(trigger.dataset.inspect));
  return true;
 }
 const stage=event.target.closest('[data-flow-stage]');
 if(!stage)return false;
 const board=stage.closest('[data-flow-board]');
 board.querySelectorAll('[data-flow-stage]').forEach(button=>button.setAttribute('aria-pressed',String(button===stage)));
 const detail=board.querySelector('[data-flow-detail]');
 detail.querySelector('small').textContent=stage.dataset.name;
 detail.querySelector('strong').textContent=stage.dataset.value;
 detail.querySelector('.flow-basis').textContent=stage.dataset.basis;
 return true;
}
