/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

export const Logo = ({ className = "w-6 h-6" }: { className?: string }) => (
  <img
    src="/icon.svg"
    alt=""
    width={28}
    height={28}
    decoding="async"
    className={className}
  />
);
