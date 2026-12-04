const areas = new Set(['ringkasan', 'material', 'lot', 'distribusi']);

export const route = path => '/' + path.split('/').map(encodeURIComponent).join('/') + '/';

export function currentRoute() {
 const path = location.pathname.replace(/^\/|\/$/g, '');
 return (path || 'ringkasan').split('/');
}

export function navigate(path, render) {
 const url = route(path);
 if (url === location.pathname) return render({focus:false});
 history.pushState(null, '', url);
 return render();
}

export function bindNavigation(render) {
 document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
      event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[href]');
  if (!link || link.target || link.download || link.origin !== location.origin ||
      link.hash || link.search) return;
  const [area, ...segments] = link.pathname.split('/').filter(Boolean);
  if (!areas.has(area)) return;
  event.preventDefault();
  navigate([area, ...segments].join('/'), render);
 });
 window.addEventListener('popstate', () => render());
}
