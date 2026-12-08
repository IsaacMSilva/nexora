import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'dataset'; id: string }
  | { name: 'dashboard'; id: string }
  | { name: 'notFound' };

export function parse(path: string): Route {
  if (path === '/' || path === '') return { name: 'home' };
  let m = /^\/datasets\/([\w-]+)\/?$/.exec(path);
  if (m) return { name: 'dataset', id: m[1]! };
  m = /^\/dashboards\/([\w-]+)\/?$/.exec(path);
  if (m) return { name: 'dashboard', id: m[1]! };
  return { name: 'notFound' };
}

export function navigate(path: string) {
  if (path === location.pathname) return;
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(parse(location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return route;
}

/** Intercepta cliques em <a> internos para navegar sem recarregar a página. */
export function linkProps(href: string) {
  return {
    href,
    onClick: (e: React.MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      navigate(href);
    },
  };
}
