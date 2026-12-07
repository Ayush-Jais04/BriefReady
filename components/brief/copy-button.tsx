'use client'

import { useState } from 'react'
import { CheckCircle2, Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function CopyButton({
  value,
  label,
  variant = 'outline',
  disabled,
}: {
  value: string
  label: string
  variant?: 'outline' | 'default' | 'ghost'
  disabled?: boolean
}) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Button size="sm" variant={variant} onClick={copy} disabled={disabled} className="gap-1.5">
      {copied ? (
        <CheckCircle2 className="size-3.5 text-confirmed" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </Button>
  )
}
