import type { ReactNode, CSSProperties } from 'react'

export interface AnimatedNumberProps {
  value?: number | null
  decimals?: number
  duration?: number
  prefix?: string
  suffix?: string
  fallback?: string
  className?: string
  animateOnMount?: boolean
  startRatio?: number
}

export function AnimatedNumber({ value, prefix = '', suffix = '', fallback = '—', className }: AnimatedNumberProps) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span className={className}>{fallback}</span>
  }
  return (
    <span className={className ? `tabular-nums ${className}` : 'tabular-nums'}>
      {prefix}
      {value}
      {suffix}
    </span>
  )
}

export function RevealSection({
  children,
  className = '',
  as: Tag = 'div',
}: {
  children: ReactNode
  className?: string
  delayMs?: number
  as?: 'div' | 'section' | 'article'
}) {
  return <Tag className={className}>{children}</Tag>
}

export function staggerStyle(_index?: number, _stepMs?: number, _maxItems?: number): CSSProperties {
  return {}
}
