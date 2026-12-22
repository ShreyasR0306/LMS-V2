import { useEffect, useRef } from 'react';
import { Mesh, Program, Renderer, Triangle } from 'ogl';
import PropTypes from 'prop-types';

const vertexShader = `
  attribute vec2 position;
  attribute vec2 uv;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragmentShader = `
  precision highp float;

  uniform vec2 uResolution;
  uniform vec2 uMouse;
  uniform float uTime;
  uniform float uSpacing;
  uniform float uMarkSize;
  uniform float uFadeSize;
  uniform float uCursorSize;
  uniform float uCursorStrength;
  uniform float uInteractive;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec2 pixel = gl_FragCoord.xy;
    vec2 cell = floor(pixel / uSpacing);
    vec2 center = (cell + 0.5) * uSpacing;
    vec2 local = pixel - center;
    vec2 surfacePoint = (center / uResolution - 0.5)
      * vec2(uResolution.x / uResolution.y, 1.0);

    float time = uTime;
    float phaseA = surfacePoint.x * 8.0 + surfacePoint.y * 2.6 + time * 0.72;
    float phaseB = surfacePoint.x * 3.2 - surfacePoint.y * 6.2 - time * 0.49;
    float phaseC = surfacePoint.x * 11.0 + surfacePoint.y * 4.5 + time * 0.31;
    float height = sin(phaseA) * 0.55 + sin(phaseB) * 0.28 + sin(phaseC) * 0.14;
    float slopeX = cos(phaseA) * 4.4 + cos(phaseB) * 0.9 + cos(phaseC) * 1.32;
    float slopeY = cos(phaseA) * 1.43 - cos(phaseB) * 1.74 + cos(phaseC) * 0.54;

    float cursorDistance = distance(pixel, uMouse);
    float cursorWave = sin(cursorDistance * 0.13 - time * 4.0)
      * exp(-cursorDistance / max(uCursorSize, 1.0))
      * uCursorStrength * uInteractive;
    height += cursorWave;

    float facing = clamp(0.5 + (slopeX * 0.58 - slopeY * 0.42) * 0.12, 0.0, 1.0);
    float crest = clamp(0.5 + height * 0.48 + facing * 0.22, 0.0, 1.0);
    float radius = mix(0.7, uSpacing * 0.27, crest) * uMarkSize;
    float distanceFromCenter = length(local);
    float mark = 1.0 - smoothstep(max(0.1, radius - 0.8), radius + 0.8, distanceFromCenter);

    vec2 uv = gl_FragCoord.xy / uResolution;
    float edgeDistance = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    float edgeFade = smoothstep(0.0, max(uFadeSize, 0.001), edgeDistance);
    float alpha = mark * edgeFade * (0.2 + crest * 0.72);
    float highlight = clamp(facing * 0.48 + crest * 0.45, 0.0, 1.0);
    vec3 color = mix(uColor * 0.38, uColor, highlight);

    gl_FragColor = vec4(color, alpha);
  }
`;

const hexToRgb = (hex) => {
  const value = hex.replace('#', '');
  const normalized = value.length === 3
    ? value.split('').map((character) => `${character}${character}`).join('')
    : value;

  return [
    parseInt(normalized.slice(0, 2), 16) / 255,
    parseInt(normalized.slice(2, 4), 16) / 255,
    parseInt(normalized.slice(4, 6), 16) / 255,
  ];
};

const PatternWaves = ({
  color = '#b7f2ef',
  spacing = 18,
  markSize = 0.82,
  fadeSize = 0.38,
  speed = 0.32,
  interactive = true,
  cursorSize = 50,
  cursorStrength = 0.6,
  className = '',
}) => {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    let renderer;
    try {
      renderer = new Renderer({
        alpha: true,
        antialias: true,
        dpr: Math.min(window.devicePixelRatio || 1, 1.25),
      });
    } catch (error) {
      console.error('Could not initialize the landing-page wave background:', error);
      container.classList.add('pattern-waves-fallback');
      return () => container.classList.remove('pattern-waves-fallback');
    }

    const { gl } = renderer;
    gl.clearColor(0, 0, 0, 0);
    container.appendChild(gl.canvas);

    const program = new Program(gl, {
      vertex: vertexShader,
      fragment: fragmentShader,
      transparent: true,
      uniforms: {
        uResolution: { value: new Float32Array([1, 1]) },
        uMouse: { value: new Float32Array([-10000, -10000]) },
        uTime: { value: 0 },
        uSpacing: { value: spacing },
        uMarkSize: { value: markSize },
        uFadeSize: { value: fadeSize },
        uCursorSize: { value: cursorSize },
        uCursorStrength: { value: cursorStrength },
        uInteractive: { value: interactive ? 1 : 0 },
        uColor: { value: new Float32Array(hexToRgb(color)) },
      },
    });
    const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarsePointer = window.matchMedia('(pointer: coarse)');
    let animationFrame = null;
    let lastFrameTime = 0;
    let pageVisible = !document.hidden;
    let inViewport = true;
    let disposed = false;

    const render = (time = 0) => {
      program.uniforms.uTime.value = (time / 1000) * speed;
      renderer.render({ scene: mesh });
    };

    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height);
      program.uniforms.uResolution.value[0] = gl.canvas.width;
      program.uniforms.uResolution.value[1] = gl.canvas.height;
      render(lastFrameTime);
    };

    const animate = (time) => {
      animationFrame = null;
      if (disposed || reducedMotion.matches || !pageVisible || !inViewport) return;

      if (time - lastFrameTime >= 1000 / 30) {
        lastFrameTime = time;
        render(time);
      }
      animationFrame = window.requestAnimationFrame(animate);
    };

    const updateAnimation = () => {
      const shouldAnimate = !disposed && !reducedMotion.matches && pageVisible && inViewport;
      if (shouldAnimate && animationFrame === null) {
        animationFrame = window.requestAnimationFrame(animate);
      } else if (!shouldAnimate && animationFrame !== null) {
        window.cancelAnimationFrame(animationFrame);
        animationFrame = null;
        render(lastFrameTime);
      }
    };

    const updatePointer = (event) => {
      if (!interactive || coarsePointer.matches) return;
      const bounds = container.getBoundingClientRect();
      const isInside = event.clientX >= bounds.left
        && event.clientX <= bounds.right
        && event.clientY >= bounds.top
        && event.clientY <= bounds.bottom;
      const pixelRatio = renderer.dpr;
      program.uniforms.uMouse.value[0] = isInside
        ? (event.clientX - bounds.left) * pixelRatio
        : -10000;
      program.uniforms.uMouse.value[1] = isInside
        ? (bounds.bottom - event.clientY) * pixelRatio
        : -10000;
      if (animationFrame === null) render(lastFrameTime);
    };

    const updatePageVisibility = () => {
      pageVisible = !document.hidden;
      updateAnimation();
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    const intersectionObserver = new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      updateAnimation();
    });
    intersectionObserver.observe(container);

    reducedMotion.addEventListener('change', updateAnimation);
    document.addEventListener('visibilitychange', updatePageVisibility);
    window.addEventListener('pointermove', updatePointer, { passive: true });

    resize();
    updateAnimation();

    return () => {
      disposed = true;
      if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      reducedMotion.removeEventListener('change', updateAnimation);
      document.removeEventListener('visibilitychange', updatePageVisibility);
      window.removeEventListener('pointermove', updatePointer);
      renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
      gl.canvas.remove();
    };
  }, [color, cursorSize, cursorStrength, fadeSize, interactive, markSize, spacing, speed]);

  return (
    <div
      className={`pattern-waves-background ${className}`.trim()}
      ref={containerRef}
      aria-hidden="true"
    />
  );
};

PatternWaves.propTypes = {
  color: PropTypes.string,
  spacing: PropTypes.number,
  markSize: PropTypes.number,
  fadeSize: PropTypes.number,
  speed: PropTypes.number,
  interactive: PropTypes.bool,
  cursorSize: PropTypes.number,
  cursorStrength: PropTypes.number,
  className: PropTypes.string,
};

export default PatternWaves;
