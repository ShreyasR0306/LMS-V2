import { useEffect, useRef } from 'react';

const CHARACTERS = ' .:-=+*#%@';
const CELL_WIDTH = 15;
const CELL_HEIGHT = 18;

const GradientAsciiBackground = () => {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!container || !canvas || !context) return undefined;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frameId;
    let lastFrame = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const bounds = container.getBoundingClientRect();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = bounds.width;
      height = bounds.height;
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      draw(0);
    };

    const draw = (time) => {
      if (!width || !height) return;
      const progress = time / 1000;
      const columns = Math.ceil(width / CELL_WIDTH);
      const rows = Math.ceil(height / CELL_HEIGHT);

      context.clearRect(0, 0, width, height);
      context.fillStyle = '#07121f';
      context.fillRect(0, 0, width, height);
      context.font = '12px ui-monospace, SFMono-Regular, Consolas, monospace';
      context.textBaseline = 'top';

      for (let column = 0; column < columns; column += 1) {
        const x = column * CELL_WIDTH;
        const horizontal = column / columns;
        const wave = height * 0.53
          + Math.sin(horizontal * 7.2 + progress * 0.65) * height * 0.14
          + Math.cos(horizontal * 13.5 - progress * 0.38) * height * 0.06;

        for (let row = 0; row < rows; row += 1) {
          const y = row * CELL_HEIGHT;
          const distance = Math.abs(y - wave);
          const glow = Math.max(0, 1 - distance / (height * 0.42));
          const shimmer = (Math.sin(horizontal * 28 - progress + row * 0.18) + 1) / 2;
          if (glow < 0.06 && shimmer < 0.82) continue;

          const brightness = Math.min(1, glow * 0.76 + shimmer * 0.28);
          const characterIndex = Math.min(
            CHARACTERS.length - 1,
            Math.floor(brightness * (CHARACTERS.length - 1)),
          );
          const hue = 190 + horizontal * 46 + Math.sin(progress * 0.3 + horizontal * 5) * 12;
          const lightness = 38 + brightness * 37;
          const alpha = 0.18 + brightness * 0.76;

          context.fillStyle = `hsla(${hue}, 92%, ${lightness}%, ${alpha})`;
          context.fillText(CHARACTERS[characterIndex], x, y);
        }
      }
    };

    const animate = (time) => {
      if (time - lastFrame >= 33) {
        draw(time);
        lastFrame = time;
      }
      frameId = window.requestAnimationFrame(animate);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(container);

    if (reducedMotion.matches) {
      resize();
    } else {
      resize();
      frameId = window.requestAnimationFrame(animate);
    }

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  return (
    <div className="gradient-ascii-background" ref={containerRef} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
};

export default GradientAsciiBackground;
