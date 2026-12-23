/** Plays the game by itself on the start screen, rather badly. */
export function animateHero(svg: SVGSVGElement) {
  const pieces = [...svg.querySelectorAll<SVGGElement>('[data-piece]')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const offsets = [
    [4, -26, -8],
    [-88, 184, 4],
    [6, 34, 8],
    [-8, -76, -12],
    [6, 4, 6],
    [2, 42, -6],
  ];
  const place = (el: SVGGElement, x: number, y: number, r: number) =>
    `translate(${Number(el.dataset.x) + x}px, ${Number(el.dataset.y) + y}px) rotate(${r}deg)`;

  let timer = 0;
  let playing = false;

  const settle = () =>
    pieces.forEach((el, i) => {
      const [x, y, r] = offsets[i];
      el.style.transform = place(el, x, y, r);
      el.style.opacity = '1';
    });

  const drop = (order: SVGGElement[], i: number) => {
    if (!playing) return;
    if (i === order.length) {
      timer = window.setTimeout(clear, 2200);
      return;
    }
    const el = order[i];
    const x = (Math.random() - 0.5) * 40;
    const y = (Math.random() - 0.5) * 130;
    const r = (Math.random() - 0.5) * 30;
    const end = place(el, x, y, r);
    el.style.transform = end;
    el.style.opacity = '1';
    el.animate([{ transform: place(el, x, -Number(el.dataset.y) - 120, r) }, { transform: end }], {
      duration: 1000,
      easing: 'linear',
    }).onfinish = () => {
      timer = window.setTimeout(() => drop(order, i + 1), 220);
    };
  };

  const clear = () => {
    pieces.forEach((el) => (el.style.opacity = '0'));
    timer = window.setTimeout(() => drop([...pieces].sort(() => Math.random() - 0.5), 0), 500);
  };

  return {
    start() {
      settle();
      if (playing || calm.matches) return;
      playing = true;
      timer = window.setTimeout(clear, 1600);
    },
    stop() {
      playing = false;
      clearTimeout(timer);
    },
  };
}
