import React, { useRef } from 'react';
import { motion, type HTMLMotionProps } from 'motion/react';

interface CardProps extends HTMLMotionProps<'div'> {
  hoverable?: boolean;
  glass?: boolean;
  spotlight?: boolean;
  tilt?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const paddingMap = {
  none: '',
  sm: 'p-3.5',
  md: 'p-5',
  lg: 'p-6',
};

export const Card: React.FC<CardProps> = ({
  hoverable = false,
  glass = false,
  spotlight = false,
  tilt = false,
  padding = 'md',
  className = '',
  children,
  onMouseMove,
  onMouseLeave,
  ...rest
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((spotlight || tilt) && cardRef.current) {
      const rect = cardRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (spotlight) {
        cardRef.current.style.setProperty('--spot-x', `${x}px`);
        cardRef.current.style.setProperty('--spot-y', `${y}px`);
      }
      if (tilt && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        const rx = ((y / rect.height) - 0.5) * -5;
        const ry = ((x / rect.width) - 0.5) * 5;
        cardRef.current.style.transform = `perspective(1000px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-2px)`;
      }
    }
    onMouseMove?.(e);
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tilt && cardRef.current) {
      cardRef.current.style.transform = '';
    }
    onMouseLeave?.(e);
  };

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`${glass ? 'nexora-glass rounded-2xl' : 'nexora-card'} ${
        hoverable ? 'nexora-card--hoverable' : ''
      } ${spotlight ? 'nexora-hover-spotlight' : ''} ${
        tilt ? 'nexora-3d-card' : ''
      } ${paddingMap[padding]} ${className}`}
      {...rest}
    >
      {children}
    </motion.div>
  );
};
