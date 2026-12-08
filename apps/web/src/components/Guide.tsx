import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Robot, type RobotMood } from './Robot';

export type GuidePage = 'home' | 'dataset' | 'dashboard';

interface Step {
  /** Seletor do elemento destacado. Sem alvo, o Nex só fala. */
  target?: string;
  title: string;
  text: string;
  mood?: RobotMood;
  /** Pula o passo se o elemento não existir (ex.: dashboard sem gráficos). */
  optional?: boolean;
}

const STEPS: Record<GuidePage, Step[]> = {
  home: [
    { title: 'Oi, eu sou o Nex!', mood: 'wave', text: 'Vou te mostrar como o nexora funciona em menos de um minuto. A ideia é simples: você envia uma planilha e eu te ajudo a entender o que tem dentro dela.' },
    { target: '[data-tour="drop"]', title: 'Comece enviando uma planilha', text: 'Arraste uma planilha do Excel (.xlsx, .xls…), do LibreOffice ou um CSV para cá, ou clique para escolher. Eu descubro sozinho o que é número, data, sim/não ou texto, até no formato brasileiro (1.234,56).' },
    { target: '[data-tour="sample"]', title: 'Não tem uma planilha à mão?', text: 'Use a planilha de exemplo: são 1.200 vendas fictícias, criadas só para você testar tudo sem medo.' },
    { target: '[data-tour="stats"]', title: 'Seus números', text: 'Aqui você acompanha quantos datasets, linhas e gráficos já tem na sua conta.' },
    { target: '[data-tour="datasets"]', title: 'Seus datasets', text: 'Cada planilha enviada vira um dataset. Clique em um para ver o perfil de cada coluna e fazer perguntas aos dados.' },
    { target: '[data-tour="dashboards"]', title: 'Dashboards', text: 'Um dashboard junta vários gráficos numa tela só. Crie um aqui ou salve gráficos direto da tela do dataset.' },
    { title: 'Estou sempre por aqui', mood: 'happy', text: 'Quando fechar este tour, eu fico no cantinho da tela. Se ficar com dúvida, clique em mim: eu explico a página em que você estiver.' },
  ],
  dataset: [
    { title: 'Este é o seu dataset', mood: 'wave', text: 'Já analisei todas as colunas da planilha. Vou te mostrar o que encontrei e como fazer perguntas aos dados.' },
    { target: '[data-tour="columns"]', title: 'O raio-x de cada coluna', text: 'Cada cartão é uma coluna. Em números, as barrinhas mostram como os valores se espalham e a linha amarela marca a mediana (o valor do meio). Em textos, aparecem os valores mais comuns.' },
    { target: '[data-tour="builder"]', title: 'Faça perguntas sem código', text: 'Escolha o que medir (soma, média, contagem…) e como agrupar. Exemplo: "soma da receita por região". Dá para filtrar também.' },
    { target: '[data-tour="chart-types"]', title: 'Escolha o gráfico', text: 'Barras, linha, rosca, tabela ou um número grande. Quando você agrupa por data, eu já troco para linha.' },
    { target: '[data-tour="save"]', title: 'Guarde o que gostou', text: 'Salve o gráfico num dashboard. Ele é recalculado sempre que você abrir, então os números nunca ficam velhos. O botão CSV baixa o resultado.' },
    { target: '[data-tour="rows"]', title: 'Os dados originais', mood: 'happy', text: 'Aqui embaixo ficam as linhas da planilha, 25 por página, para você conferir qualquer valor.' },
  ],
  dashboard: [
    { target: '[data-tour="board-title"]', title: 'Seu dashboard', mood: 'wave', text: 'Clique no nome ou na descrição para editar. Tudo é salvo quando você sai do campo.' },
    { target: '[data-tour="board-empty"]', title: 'Ainda vazio', optional: true, text: 'Para adicionar gráficos, abra um dataset, monte uma consulta e use "Salvar no dashboard".' },
    { target: '[data-tour="widgets"]', title: 'Gráficos salvos', optional: true, text: 'Cada cartão é uma consulta salva, recalculada com os dados atuais toda vez que a página abre.' },
    { target: '[data-tour="widget-tools"]', title: 'Organize do seu jeito', optional: true, mood: 'happy', text: 'Troque o tipo de gráfico, mude a ordem com as setas ou remova o que não precisa mais. Clique no título para renomear.' },
  ],
};

const storageKey = (user: number, page: GuidePage) => `nexora:tour:${user}:${page}`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Espera a página marcar que terminou de carregar (data-page-ready). */
function whenReady(cb: () => void) {
  let tries = 0;
  const timer = setInterval(() => {
    if (document.querySelector('[data-page-ready]') || ++tries > 30) {
      clearInterval(timer);
      cb();
    }
  }, 150);
  return () => clearInterval(timer);
}

const visible = (el: Element | null): el is HTMLElement => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth;
};

export function Guide({ userId, page }: { userId: number; page: GuidePage | null }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [talking, setTalking] = useState(false);
  const next = useRef<HTMLButtonElement>(null);

  const begin = useCallback((p: GuidePage) => {
    setSteps(STEPS[p].filter((s) => !s.optional || visible(document.querySelector(s.target!))));
    setIndex(0);
  }, []);
  const start = useCallback(() => { if (page) whenReady(() => begin(page)); }, [page, begin]);

  const close = useCallback(() => {
    if (page) localStorage.setItem(storageKey(userId, page), 'done');
    setSteps(null);
    setRect(null);
  }, [page, userId]);

  // Primeira visita a cada tipo de página: o Nex se apresenta sozinho.
  useEffect(() => {
    setSteps(null);
    if (!page || localStorage.getItem(storageKey(userId, page))) return;
    let cancel = () => {};
    const t = setTimeout(() => { cancel = whenReady(() => begin(page)); }, 500);
    return () => { clearTimeout(t); cancel(); };
  }, [page, userId, begin]);

  // Outros pontos do app podem pedir o tour (ex.: botão "Fazer o tour").
  useEffect(() => {
    window.addEventListener('nexora:tour', start);
    return () => window.removeEventListener('nexora:tour', start);
  }, [start]);

  const step = steps?.[index];

  // Ao trocar de passo: rola até o alvo, o Nex "fala" e o foco vai para o botão principal.
  useEffect(() => {
    if (!step) return;
    const el = step.target ? document.querySelector(step.target) : null;
    const behavior = reduced() ? 'auto' : 'smooth';
    if (visible(el)) {
      // No celular o balão ocupa a parte de baixo: o alvo sobe para o topo, logo abaixo da barra.
      if (innerWidth <= 860) scrollTo({ top: el.getBoundingClientRect().top + scrollY - 80, behavior });
      else el.scrollIntoView({ block: 'center', behavior });
    }
    setTalking(true);
    const t = setTimeout(() => setTalking(false), 1600);
    next.current?.focus({ preventScroll: true });
    return () => clearTimeout(t);
  }, [step]);

  // Acompanha a posição do alvo enquanto a página rola ou muda de tamanho.
  useLayoutEffect(() => {
    if (!step?.target) {
      setRect(null);
      return;
    }
    let raf = 0;
    let last = '';
    const loop = () => {
      const el = document.querySelector(step.target!);
      const r = visible(el) ? el.getBoundingClientRect() : null;
      const sig = r ? `${r.x}|${r.y}|${r.width}|${r.height}` : '';
      if (sig !== last) {
        last = sig;
        setRect(r);
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [step]);

  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [steps, close]);

  if (!page) return null;

  if (!steps || !step) {
    return (
      <button className="guide-fab" data-tour="help" onClick={start} aria-label="Pedir ajuda ao Nex" title="Ajuda do Nex">
        <Robot size={54} mood="idle" />
        <span className="guide-fab-label">Ajuda</span>
      </button>
    );
  }

  const last = index === steps.length - 1;
  // Se o alvo estiver no canto inferior direito, o Nex muda para a esquerda para não cobrir.
  const dockLeft = !!rect && rect.right > innerWidth - 440 && rect.bottom > innerHeight - 300;
  const mood: RobotMood = talking ? 'talk' : step.mood ?? 'idle';
  const pad = 8;

  return (
    <>
      <div className={`guide-veil ${rect ? 'guide-veil-off' : ''}`} aria-hidden="true" />
      {rect && (
        <div className="guide-spot" aria-hidden="true"
          style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      )}
      <section className={`guide ${dockLeft ? 'guide-left' : ''}`} role="dialog" aria-modal="false" aria-labelledby="guide-title" aria-describedby="guide-text">
        <div className="guide-bubble" key={`${page}-${index}`}>
          <div className="guide-progress" aria-hidden="true">
            {steps.map((_, i) => <i key={i} className={i <= index ? 'on' : ''} />)}
          </div>
          <p className="guide-count">Passo {index + 1} de {steps.length}</p>
          <h2 id="guide-title">{step.title}</h2>
          <p id="guide-text" aria-live="polite">{step.text}</p>
          <div className="guide-actions">
            <button className="btn btn-quiet" onClick={close}>{last ? 'Fechar' : 'Pular tour'}</button>
            <span>
              {index > 0 && <button className="btn" onClick={() => setIndex(index - 1)}>Voltar</button>}
              <button ref={next} className="btn btn-primary" onClick={() => (last ? close() : setIndex(index + 1))}>
                {last ? 'Entendi!' : 'Próximo'}
              </button>
            </span>
          </div>
        </div>
        <Robot size={92} mood={mood} className="guide-robot" />
      </section>
    </>
  );
}

/** Abre o tour da página atual a partir de qualquer botão. */
export const startTour = () => window.dispatchEvent(new Event('nexora:tour'));
