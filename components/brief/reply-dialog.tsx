'use client'

import { useState } from 'react'
import { Loader2, MessageSquarePlus } from 'lucide-react'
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

interface ReplyDialogProps {
  disabled?: boolean
  isMerging: boolean
  mergeError: string | null
  onMerge: (replyText: string) => Promise<void>
}

export function ReplyDialog({ disabled = false, isMerging, mergeError, onMerge }: ReplyDialogProps) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (draft.trim().length === 0) {
      setValidationError('Please paste the client’s follow-up reply before merging.')
      return
    }
    setValidationError(null)
    await onMerge(draft)
    setDraft('')
    setOpen(false)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setValidationError(null)
      }}
    >
      <DialogTrigger
        render={
          <Button size="sm" variant="outline" disabled={disabled} className="gap-1.5" />
        }
      >
        <MessageSquarePlus className="size-3.5" aria-hidden="true" />
        Paste Client Reply
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Paste Client Reply</DialogTitle>
            <DialogDescription>
              Merge a follow-up email or Slack reply into the current brief. Confirmed items stay intact unless changed, and every update is logged with its verbatim quote.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <label htmlFor="client-reply-input" className="sr-only">
              Client follow-up reply
            </label>
            <textarea
              id="client-reply-input"
              rows={6}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                if (validationError && e.target.value.trim().length > 0) {
                  setValidationError(null)
                }
              }}
              placeholder="Paste the client's reply here (e.g., &quot;We need 5 pages total. Budget is $1,200, launch by next Friday, and we'll use Stripe for payments.&quot;)"
              className="thin-scroll w-full resize-y rounded-md border border-border bg-background p-3 font-mono text-xs leading-6 text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              disabled={isMerging}
            />
            {(validationError || mergeError) && (
              <p role="alert" className="text-xs text-missing">
                {validationError ?? mergeError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={isMerging}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isMerging} className="gap-1.5">
              {isMerging && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {isMerging ? 'Merging…' : 'Merge into Brief'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
