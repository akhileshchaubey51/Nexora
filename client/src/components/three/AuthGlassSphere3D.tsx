import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import type * as THREE from 'three';

function EmeraldGlassComposition({ isMobile }: { isMobile: boolean }) {
  const rootRef = useRef<THREE.Group>(null);
  const ringARef = useRef<THREE.Mesh>(null);
  const ringBRef = useRef<THREE.Mesh>(null);
  const pointerLightRef = useRef<THREE.PointLight>(null);
  const satellitesRef = useRef<THREE.Group>(null);

  const satelliteSpecs = useMemo(() => {
    const all = [
      { pos: [-2.8, 1.4, -0.6] as [number, number, number], r: 0.38, color: '#238653', speed: 0.7 },
      { pos: [2.7, -1.2, -0.4] as [number, number, number], r: 0.46, color: '#328B58', speed: 0.6 },
      { pos: [2.2, 1.8, -1.2] as [number, number, number], r: 0.24, color: '#D9F45A', speed: 0.9 },
      { pos: [-2.3, -1.6, -0.8] as [number, number, number], r: 0.28, color: '#91CBA3', speed: 0.8 },
      { pos: [0.2, 2.7, -1.5] as [number, number, number], r: 0.22, color: '#91CBA3', speed: 1.0 },
      { pos: [-0.4, -2.5, -1.1] as [number, number, number], r: 0.32, color: '#176B45', speed: 0.75 },
    ];
    return isMobile ? all.slice(0, 3) : all;
  }, [isMobile]);

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    if (rootRef.current) {
      const targetX = state.pointer.y * 0.14;
      const targetY = state.pointer.x * 0.18;
      rootRef.current.rotation.x += (targetX - rootRef.current.rotation.x) * 0.04;
      rootRef.current.rotation.y += (targetY - rootRef.current.rotation.y) * 0.04;
    }
    if (ringARef.current) {
      ringARef.current.rotation.z += delta * 0.14;
      ringARef.current.rotation.x = Math.PI / 3 + Math.sin(t * 0.35) * 0.08;
    }
    if (ringBRef.current) {
      ringBRef.current.rotation.y -= delta * 0.18;
    }
    if (pointerLightRef.current) {
      pointerLightRef.current.position.x = state.pointer.x * 4.5;
      pointerLightRef.current.position.y = state.pointer.y * 3.5;
    }
    if (satellitesRef.current) {
      satellitesRef.current.children.forEach((child, idx) => {
        const spec = satelliteSpecs[idx];
        if (!spec) return;
        child.position.y = spec.pos[1] + Math.sin(t * spec.speed + idx) * 0.18;
      });
    }
  });

  return (
    <group ref={rootRef}>
      <ambientLight intensity={0.65} color="#b7cdbb" />
      <directionalLight position={[5, 6, 4]} intensity={1.8} color="#e8f7a0" />
      <pointLight ref={pointerLightRef} position={[0, 0, 4.5]} intensity={2.2} color="#91cba3" />
      <pointLight position={[-4, -3, -2]} intensity={1.5} color="#238653" />

      {/* Central Large Transparent Emerald Glass Sphere */}
      <mesh>
        <sphereGeometry args={[2.05, isMobile ? 32 : 64, isMobile ? 32 : 64]} />
        <meshPhysicalMaterial
          color="#176B45"
          emissive="#092B1B"
          emissiveIntensity={0.35}
          transmission={0.78}
          opacity={0.92}
          transparent
          roughness={0.1}
          metalness={0.08}
          ior={1.38}
          thickness={1.4}
          clearcoat={1}
          clearcoatRoughness={0.08}
        />
      </mesh>

      {/* Inner Subtle Core Halo */}
      <mesh>
        <sphereGeometry args={[1.42, 32, 32]} />
        <meshStandardMaterial
          color="#238653"
          emissive="#328B58"
          emissiveIntensity={0.35}
          transparent
          opacity={0.22}
          wireframe
        />
      </mesh>

      {/* Floating 3D Torus Rings */}
      <mesh ref={ringARef} rotation={[Math.PI / 3, 0.35, 0]}>
        <torusGeometry args={[2.72, 0.042, 18, isMobile ? 64 : 110]} />
        <meshStandardMaterial
          color="#91CBA3"
          emissive="#238653"
          emissiveIntensity={0.5}
          metalness={0.75}
          roughness={0.18}
        />
      </mesh>

      {!isMobile && (
        <mesh ref={ringBRef} rotation={[-Math.PI / 4, -0.4, 0.4]}>
          <torusGeometry args={[3.25, 0.026, 16, 110]} />
          <meshStandardMaterial
            color="#D9F45A"
            emissive="#328B58"
            emissiveIntensity={0.35}
            metalness={0.65}
            roughness={0.22}
            transparent
            opacity={0.72}
          />
        </mesh>
      )}

      {/* Glossy Emerald Satellite Spheres */}
      <group ref={satellitesRef}>
        {satelliteSpecs.map((s, i) => (
          <mesh key={i} position={s.pos}>
            <sphereGeometry args={[s.r, 24, 24]} />
            <meshPhysicalMaterial
              color={s.color}
              roughness={0.14}
              metalness={0.25}
              clearcoat={1}
              clearcoatRoughness={0.1}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function detectWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

export const AuthGlassSphere3D: React.FC = () => {
  const [webgl, setWebgl] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    setWebgl(detectWebGL());
    const updateSize = () => setIsMobile(window.innerWidth < 768);
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  if (!webgl) {
    return (
      <div
        aria-hidden="true"
        className="nexora-3d-perspective pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
      >
        <div
          className="relative flex h-[480px] w-[480px] items-center justify-center rounded-full border border-[#D9F45A]/22 shadow-[inset_0_0_80px_rgba(145,203,163,0.24),0_0_120px_rgba(35,134,83,0.38)]"
          style={{
            background:
              'radial-gradient(circle at 35% 30%, rgba(145,203,163,0.24), rgba(16,69,44,0.48) 55%, rgba(9,43,27,0.88) 100%)',
          }}
        >
          <div
            className="absolute h-[560px] w-[560px] rounded-full border-2 border-[#91CBA3]/30"
            style={{ transform: 'rotateX(68deg) rotateY(18deg)' }}
          />
          <div
            className="absolute h-[640px] w-[640px] rounded-full border border-[#D9F45A]/25"
            style={{ transform: 'rotateX(62deg) rotateY(-24deg)' }}
          />
          <span className="nexora-ambient-particle absolute -top-4 left-12 h-8 w-8 rounded-full bg-gradient-to-br from-[#D9F45A] to-[#238653] shadow-lg" />
          <span className="nexora-ambient-particle absolute right-8 bottom-12 h-11 w-11 rounded-full bg-gradient-to-br from-[#91CBA3] to-[#176B45] shadow-lg" />
        </div>
      </div>
    );
  }

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <Suspense fallback={null}>
        <Canvas
          dpr={isMobile ? [1, 1.25] : [1, 1.75]}
          camera={{ position: [0, 0, 6.2], fov: 44 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'default' }}
        >
          <EmeraldGlassComposition isMobile={isMobile} />
        </Canvas>
      </Suspense>
    </div>
  );
};
