import { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { CHARMS, type CharmId } from '../../utils/mysteryShop';
import { buildCharm } from './models';

export default function CharmModel({ charmId }: { charmId: Extract<CharmId, 'dragon' | 'santa' | 'horse' | 'princess' | 'naruto'> }) {
  const holder = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    const container = holder.current;
    if (!container) return;

    // Probe before constructing the renderer to keep unsupported browsers quiet.
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
    if (!context) return;

    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    } catch {
      return;
    }

    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;
    const scene = new T.Scene();
    const radius = charmId === 'dragon' ? 2.55 : 1.58;
    const camera = new T.OrthographicCamera(-radius, radius, radius, -radius, 0.1, 30);
    camera.position.set(1.5, 1.3, 6.5);
    camera.lookAt(charmId === 'dragon' ? -0.03 : 0, charmId === 'dragon' ? 0.12 : 0.05, 0);
    const keyLight = new T.DirectionalLight('#fff4dd', 2.3);
    keyLight.position.set(3, 5, 5);
    const rimLight = new T.DirectionalLight('#d7c8ff', 1.45);
    rimLight.position.set(-4, 2, -4);
    const model = new T.Group();
    model.rotation.y = -0.25;
    scene.add(model, keyLight, rimLight, new T.HemisphereLight('#fff5e7', '#8f76b7', 1.3));
    const move = buildCharm(charmId, model);

    canvas.className = 'block h-full w-full';
    container.replaceChildren(canvas);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let onScreen = false;
    let elapsed = 0;
    let previousTime = 0;

    function draw() {
      move(elapsed);
      renderer.render(scene, camera);
    }

    function tick(now: number) {
      if (!onScreen || reduced.matches || document.hidden) {
        frame = 0;
        return;
      }
      if (previousTime) elapsed += Math.min(now - previousTime, 50) / 1000;
      previousTime = now;
      draw();
      frame = window.requestAnimationFrame(tick);
    }

    function syncAnimation() {
      window.cancelAnimationFrame(frame);
      previousTime = 0;
      if (reduced.matches) elapsed = 0;
      draw();
      frame = onScreen && !reduced.matches && !document.hidden ? window.requestAnimationFrame(tick) : 0;
    }

    function resize() {
      renderer.setSize(Math.max(container!.clientWidth, 1), Math.max(container!.clientHeight, 1), false);
      draw();
    }

    const sizeObserver = new ResizeObserver(resize);
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      syncAnimation();
    });
    sizeObserver.observe(container);
    visibilityObserver.observe(container);
    reduced.addEventListener('change', syncAnimation);
    document.addEventListener('visibilitychange', syncAnimation);
    resize();
    setAvailable(true);

    return () => {
      window.cancelAnimationFrame(frame);
      reduced.removeEventListener('change', syncAnimation);
      document.removeEventListener('visibilitychange', syncAnimation);
      sizeObserver.disconnect();
      visibilityObserver.disconnect();
      scene.traverse((object) => {
        if (object instanceof T.Mesh) {
          object.geometry.dispose();
          object.material.dispose();
        }
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, [charmId]);

  return (
    <>
      <div ref={holder} className="absolute inset-0" />
      {!available && <span className="absolute inset-0 grid place-items-center charm-model-fallback">{CHARMS[charmId].symbol}</span>}
    </>
  );
}
