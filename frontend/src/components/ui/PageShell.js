import React from 'react';
import { Stack } from '@mui/material';
import { motion, useReducedMotion } from 'framer-motion';

const MotionStack = motion.create(Stack);

export default function PageShell({ children, delay = 0, fillHeight = false, spacing = 3 }) {
  const reduceMotion = useReducedMotion();

  return (
    <MotionStack
      initial={reduceMotion ? false : { opacity: 0, ...(fillHeight ? {} : { y: 12 }) }}
      animate={fillHeight ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.35, delay, ease: 'easeOut' }}
      spacing={spacing}
      useFlexGap
      sx={{ width: '100%', minWidth: 0, ...(fillHeight && {
        height: '100%',
        // Em janelas muito baixas, os controles podem rolar dentro da área de conteúdo.
        minHeight: 'min-content',
      }) }}
    >
      {children}
    </MotionStack>
  );
}
