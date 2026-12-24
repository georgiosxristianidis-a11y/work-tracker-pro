import type { ReactNode } from 'react';
import { MotionConfig } from 'motion/react';

interface SecondaryMotionConfigProps {
  reducedMotion: 'always' | 'user';
  children: ReactNode;
}

export function SecondaryMotionConfig({ reducedMotion, children }: SecondaryMotionConfigProps) {
  return <MotionConfig reducedMotion={reducedMotion}>{children}</MotionConfig>;
}
