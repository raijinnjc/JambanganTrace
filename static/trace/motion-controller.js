const running = new WeakMap();
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function timing(target, token) {
 const value = getComputedStyle(target).getPropertyValue(token).trim();
 return parseFloat(value) * (value.endsWith('ms') ? 1 : 1000);
}

function animate(target, frames, duration, easing) {
 running.get(target)?.cancel();
 if (reduced() || !target.animate) return null;
 const playback = target.animate(frames, {
  duration: timing(target, duration),
  easing: getComputedStyle(target).getPropertyValue(easing).trim(),
  fill: 'both',
 });
 running.set(target, playback);
 playback.finished.then(() => {
  if (running.get(target) !== playback) return;
  running.delete(target);
  playback.cancel();
 }).catch(() => {});
 return playback;
}

export function revealChange(target) {
 if (!target) return;
 animate(target, [{opacity:.62,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],
  '--motion-normal','--ease-enter');
}

export function drawerController(dialog) {
 let owner = null;
 let generation = 0;
 let openingFrame = 0;

 function finish(ticket) {
  if (ticket !== generation || !dialog.open) return;
  dialog.close();
  dialog.removeAttribute('data-closing');
  if (owner?.isConnected) owner.focus({preventScroll:true});
  owner = null;
 }

 function close() {
  if (!dialog.open || dialog.hasAttribute('data-closing')) return;
  cancelAnimationFrame(openingFrame);
  const ticket = ++generation;
  const current = getComputedStyle(dialog).transform;
  dialog.removeAttribute('data-shown');
  dialog.setAttribute('data-closing','');
  const playback = animate(dialog,[{transform:current},{transform:'translateX(100%)'}],
   '--motion-normal','--ease-exit');
  if (!playback) finish(ticket);
  else playback.finished.then(() => finish(ticket)).catch(() => {});
 }

 dialog.addEventListener('cancel',event => {event.preventDefault();close();});
 dialog.addEventListener('submit',event => {
  if (!event.target.matches('[method=dialog]')) return;
  event.preventDefault();
  close();
 });

 let backdropStart = false;
 function outside(event) {
  if(event.target!==dialog)return false;
  const bounds=dialog.getBoundingClientRect();
  return event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom;
 }
 dialog.addEventListener('pointerdown',event => {backdropStart=outside(event);});
 dialog.addEventListener('click',event => {if(backdropStart&&outside(event))close();backdropStart=false;});

 return function show(trigger) {
  ++generation;
  cancelAnimationFrame(openingFrame);
  const current = dialog.open ? getComputedStyle(dialog).transform : 'translateX(100%)';
  dialog.removeAttribute('data-closing');
  if (trigger?.isConnected && !dialog.contains(trigger)) owner = trigger;
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector('[autofocus]')?.focus({preventScroll:true});

  if (reduced()) dialog.setAttribute('data-shown','');
  else openingFrame=requestAnimationFrame(()=>dialog.setAttribute('data-shown',''));
  animate(dialog,[{transform:current},{transform:'translateX(0)'}],'--motion-panel','--ease-enter');
 };
}
