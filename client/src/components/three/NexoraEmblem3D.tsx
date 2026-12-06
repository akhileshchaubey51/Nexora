import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { NexoraLogo } from '../ui/NexoraLogo';
import { useTheme } from '../../context/ThemeContext';

function OrbitalNexusCore({
  interactive = true,
  primaryColor,
  secondaryColor,
}: {
  interactive?: boolean;
  primaryColor: string;
  secondaryColor: string;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);

  useFrame((state, delta) => {
    if (!groupRef.current) return;
    groupRef.current.rotation.y += delta * 0.42;
    if (interactive) {
      const targetX = state.pointer.y * 0.24;
      const targetZ = -state.pointer.x * 0.2;
      groupRef.current.rotation.x += (targetX - groupRef.current.rotation.x) * 0.06;
      groupRef.current.rotation.z += (targetZ - groupRef.current.rotation.z) * 0.06;
    }
    if (ring1Ref.current) ring1Ref.current.rotation.z += delta * 0.34;
    if (ring2Ref.current) ring2Ref.current.rotation.x -= delta * 0.38;
  });

  return (
    <group ref={groupRef}>
      <mesh>
        <icosahedronGeometry args={[0.92, 1]} />
        <meshStandardMaterial
          color={primaryColor}
          emissive={primaryColor}
          emissiveIntensity={0.45}
          roughness={0.22}
          metalness={0.75}
          wireframe
        />
      </mesh>
      <mesh>
        <octahedronGeometry args={[0.56, 0]} />
        <meshStandardMaterial
          color={secondaryColor}
          emissive={secondaryColor}
          emissiveIntensity={0.35}
          roughness={0.18}
          metalness={0.85}
        />
      </mesh>
      <mesh ref={ring1Ref} rotation={[Math.PI / 3, 0.4, 0]}>
        <torusGeometry args={[1.38, 0.032, 16, 72]} />
        <meshStandardMaterial
          color={secondaryColor}
          emissive={secondaryColor}
          emissiveIntensity={0.4}
          metalness={0.6}
          roughness={0.2}
        />
      </mesh>
      <mesh ref={ring2Ref} rotation={[-Math.PI / 4, 0.6, 0.5]}>
        <torusGeometry args={[1.62, 0.024, 16, 72]} />
        <meshStandardMaterial
          color={primaryColor}
          emissive={primaryColor}
          emissiveIntensity={0.35}
          metalness={0.6}
          roughness={0.25}
        />
      </mesh>
    </group>
  );
}

function canUseWebGL(): boolean {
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

interface NexoraEmblem3DProps {
  className?: string;
  size?: number;
  interactive?: boolean;
}

/**
 * Lightweight 3D NEXORA emblem that follows active theme CSS tokens,
 * pauses when offscreen via IntersectionObserver, and degrades cleanly when WebGL/reduced-motion applies.
 */
export const NexoraEmblem3D: React.FC<NexoraEmblem3DProps> = ({
  className = '',
  size = 160,
  interactive = true,
}) => {
  const { theme, preset } = useTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [webglReady, setWebglReady] = useState(false);
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    setWebglReady(canUseWebGL());
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setIsVisible(entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const colors = useMemo(() => {
    if (typeof window === 'undefined') {
      return { primary: '#20BFA9', secondary: '#75CBE0' };
    }
    const styles = getComputedStyle(document.documentElement);
    return {
      primary: styles.getPropertyValue('--accent-primary').trim() || '#20BFA9',
      secondary: styles.getPropertyValue('--accent-secondary').trim() || '#75CBE0',
    };
  }, [theme, preset]);

  if (!webglReady) {
    return (
      <div
        ref={hostRef}
        className={`flex items-center justify-center rounded-3xl border border-[var(--border-subtle)] bg-[var(--accent-soft)] ${className}`}
        style={{ width: size, height: size }}
      >
        <NexoraLogo size={Math.round(size * 0.42)} showWordmark={false} />
      </div>
    );
  }

  return (
    <div ref={hostRef} className={className} style={{ width: size, height: size }}>
      <Suspense
        fallback={
          <div className="flex h-full w-full items-center justify-center">
            <NexoraLogo size={48} showWordmark={false} />
          </div>
        }
      >
        <Canvas
          dpr={[1, 1.5]}
          frameloop={isVisible ? 'always' : 'demand'}
          camera={{ position: [0, 0, 4.3], fov: 42 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        >
          <ambientLight intensity={0.78} />
          <pointLight position={[4, 4, 4]} intensity={2.2} color={colors.secondary} />
          <pointLight position={[-4, -3, 3]} intensity={1.8} color={colors.primary} />
          <OrbitalNexusCore
            interactive={interactive}
            primaryColor={colors.primary}
            secondaryColor={colors.secondary}
          />
        </Canvas>
      </Suspense>
    </div>
  );
};
