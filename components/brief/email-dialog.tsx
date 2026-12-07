'use client'

import { Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { CopyButton } from './copy-button'

export function EmailDialog({ email, count }: { email: string; count: number }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" className="gap-1.5" />}>
        <Mail className="size-3.5" aria-hidden="true" />
        Generate Ready-to-Send Email
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Client email</DialogTitle>
          <DialogDescription>
            {count} {count === 1 ? 'question' : 'questions'} included, ordered by priority. Review before sending.
          </DialogDescription>
        </DialogHeader>
        <pre className="thin-scroll max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-background p-4 font-mono text-xs leading-6 text-foreground/90">
          {email}
        </pre>
        <DialogFooter>
          <CopyButton value={email} label="Copy Email" variant="default" />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
