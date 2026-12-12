'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Ban, Loader2 } from 'lucide-react'

export type ListingAuthor = {
  userId: string
  advertiserId?: string
  name: string
  username?: string | null
  telegramId?: string | null
  companyName?: string | null
  isBanned?: boolean
  banReason?: string | null
  isDeleted?: boolean
  deletedAt?: string | null
  role?: string | null
}

type ListingLike = {
  author?: ListingAuthor | null
  advertiser?: {
    id?: string
    userId?: string
    companyName?: string
    user?: {
      id?: string
      telegramId?: string
      username?: string
      firstName?: string
      lastName?: string
      isBanned?: boolean
      banReason?: string | null
      role?: string
      deletedAt?: string | null
      identityFirstName?: string | null
      identityLastName?: string | null
      identityUsername?: string | null
      identityCompanyName?: string | null
    }
  }
}

const API = process.env.NEXT_PUBLIC_API_URL

function authHeaders() {
  return {
    Authorization: `Bearer ${typeof window !== 'undefined' ? localStorage.getItem('influenta_token') : ''}`,
    'Content-Type': 'application/json',
  }
}

export function resolveListingAuthor(listing: ListingLike): ListingAuthor | null {
  if (listing.author && (listing.author.userId || listing.author.telegramId || listing.author.name)) {
    return listing.author
  }
  const adv = listing.advertiser
  const user = adv?.user
  if (!adv && !user) return null
  const snapName = `${user?.identityFirstName || ''} ${user?.identityLastName || ''}`.trim()
  const liveName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim()
  const deleted =
    !!user?.deletedAt || liveName.toLowerCase().replace(/ё/g, 'е') === 'удаленный аккаунт'
  return {
    userId: user?.id || adv?.userId || '',
    name: (deleted ? snapName : liveName) || snapName || adv?.companyName || liveName || '—',
    username: (deleted ? user?.identityUsername || user?.username : user?.username || user?.identityUsername) || null,
    telegramId: user?.telegramId || null,
    companyName: user?.identityCompanyName || adv?.companyName || null,
    isBanned: !!user?.isBanned,
    banReason: user?.banReason || null,
    isDeleted: deleted,
    deletedAt: user?.deletedAt || null,
    role: user?.role || null,
  }
}

export function ListingAuthorInfo({ author }: { author: ListingAuthor | null }) {
  if (!author) return <span className="text-telegram-textSecondary">—</span>

  const username = author.username?.replace(/^@+/, '')
  const profileHref = `/admin/users?q=${encodeURIComponent(author.telegramId || author.userId || author.name)}`
  const company =
    author.companyName && author.companyName !== author.name ? author.companyName : null

  return (
    <div className="space-y-0.5 min-w-[180px]">
      <Link href={profileHref} className="text-telegram-primary hover:underline font-medium">
        {author.name || '—'}
      </Link>
      {company && <div className="text-xs text-telegram-textSecondary">{company}</div>}
      <div className="text-xs text-telegram-textSecondary">{username ? `@${username}` : 'нет @username'}</div>
      <div className="text-xs">Telegram ID: {author.telegramId || '—'}</div>
      <div className="flex flex-wrap gap-1 pt-1">
        {author.isBanned && (
          <Badge variant="danger" title={author.banReason || ''}>
            Бан
          </Badge>
        )}
        {author.isDeleted && <Badge variant="warning">Удалён</Badge>}
      </div>
      {author.isBanned && author.banReason && (
        <div className="text-xs text-red-400/80 max-w-[220px] truncate" title={author.banReason}>
          {author.banReason}
        </div>
      )}
    </div>
  )
}

export function ListingAuthorActions({
  author,
  onDone,
}: {
  author: ListingAuthor | null
  onDone?: (result: { type: 'ban' | 'close'; userId: string; closedListings: number }) => void
}) {
  const [busy, setBusy] = useState<'ban' | 'close' | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!author?.userId) return null
  if (author.role === 'admin') return null

  const ban = async () => {
    const reason = window.prompt('Причина бана (увидит пользователь):', 'Спам: дубли объявлений')
    if (!reason || !reason.trim()) return
    if (
      !window.confirm(
        `Забанить автора и закрыть все его активные объявления?\n\nПричина: ${reason.trim()}`,
      )
    ) {
      return
    }
    setBusy('ban')
    setError(null)
    try {
      const res = await fetch(`${API}/admin/users/${author.userId}/ban`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ reason: reason.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message
        throw new Error(msg || 'Не удалось забанить')
      }
      onDone?.({
        type: 'ban',
        userId: author.userId,
        closedListings: Number(data?.closedListings || 0),
      })
      window.alert(
        `Автор заблокирован. Закрыто объявлений: ${Number(data?.closedListings || 0)}`,
      )
    } catch (e: any) {
      setError(e?.message || 'Ошибка бана')
    } finally {
      setBusy(null)
    }
  }

  const closeAll = async () => {
    if (!window.confirm('Закрыть все объявления автора? Активные и приостановленные будут закрыты.')) return
    setBusy('close')
    setError(null)
    try {
      const res = await fetch(`${API}/admin/users/${author.userId}/close-listings`, {
        method: 'POST',
        headers: authHeaders(),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message
        throw new Error(msg || 'Не удалось закрыть объявления')
      }
      onDone?.({
        type: 'close',
        userId: author.userId,
        closedListings: Number(data?.closedListings || 0),
      })
      window.alert(`Закрыто объявлений: ${Number(data?.closedListings || 0)}`)
    } catch (e: any) {
      setError(e?.message || 'Ошибка')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {!author.isBanned && (
        <Button size="sm" variant="danger" disabled={busy !== null} onClick={ban}>
          {busy === 'ban' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5 mr-1" />}
          Забанить автора
        </Button>
      )}
      <Button size="sm" variant="secondary" disabled={busy !== null} onClick={closeAll}>
        {busy === 'close' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
        Закрыть все объявления автора
      </Button>
      {error && <div className="text-xs text-red-400 max-w-[220px]">{error}</div>}
    </div>
  )
}

export function ListingModerationActions({
  listingId,
  pending,
  onDone,
}: {
  listingId: string
  pending: boolean
  onDone?: (action: 'approve' | 'reject') => void
}) {
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!pending) return null

  const approve = async () => {
    if (!window.confirm('Одобрить объявление? Оно станет видно блогерам, им уйдёт уведомление.')) return
    setBusy('approve')
    setError(null)
    try {
      const res = await fetch(`${API}/admin/listings/${listingId}/approve`, {
        method: 'POST',
        headers: authHeaders(),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message
        throw new Error(msg || 'Не удалось одобрить')
      }
      onDone?.('approve')
    } catch (e: any) {
      setError(e?.message || 'Ошибка')
    } finally {
      setBusy(null)
    }
  }

  const reject = async () => {
    const reason = window.prompt('Причина отклонения (увидит автор):', 'Запрещённая тематика')
    if (!reason || !reason.trim()) return
    setBusy('reject')
    setError(null)
    try {
      const res = await fetch(`${API}/admin/listings/${listingId}/reject`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ reason: reason.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message
        throw new Error(msg || 'Не удалось отклонить')
      }
      onDone?.('reject')
    } catch (e: any) {
      setError(e?.message || 'Ошибка')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button size="sm" variant="primary" disabled={busy !== null} onClick={approve}>
        {busy === 'approve' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
        Одобрить
      </Button>
      <Button size="sm" variant="secondary" disabled={busy !== null} onClick={reject}>
        {busy === 'reject' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
        Отклонить
      </Button>
      {error && <div className="text-xs text-red-400 max-w-[220px]">{error}</div>}
    </div>
  )
}
