'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ListingAuthorInfo, resolveListingAuthor } from '@/components/admin/listing-author'

const API = process.env.NEXT_PUBLIC_API_URL

function offerAuthorLine(user: any) {
  if (!user) return 'Автор: —'
  const live = `${user.firstName || ''} ${user.lastName || ''}`.trim()
  const snap = `${user.identityFirstName || ''} ${user.identityLastName || ''}`.trim()
  const anonymized = live.toLowerCase().replace(/ё/g, 'е') === 'удаленный аккаунт'
  const name = (anonymized && snap ? snap : live || snap) || '—'
  const username = user.username || (anonymized ? user.identityUsername : '')
  return [
    `Автор: ${name}`,
    username ? `@${String(username).replace(/^@/, '')}` : '',
    user.telegramId ? `Telegram ID ${user.telegramId}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function authHeaders() {
  return {
    Authorization: `Bearer ${typeof window !== 'undefined' ? localStorage.getItem('influenta_token') : ''}`,
    'Content-Type': 'application/json',
  }
}

export function ModerationQueue() {
  const [listings, setListings] = useState<any[]>([])
  const [offers, setOffers] = useState<any[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const resp = await fetch(`${API}/admin/moderation/pending`, {
        headers: authHeaders(),
        cache: 'no-store',
      })
      if (!resp.ok) throw new Error('Не удалось загрузить очередь модерации')
      const data = await resp.json()
      setListings(Array.isArray(data?.listings) ? data.listings : [])
      setOffers(Array.isArray(data?.offers) ? data.offers : [])
      setError(null)
    } catch (e: any) {
      setError(e?.message || 'Ошибка загрузки очереди')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const act = async (url: string, body?: { reason?: string }) => {
    setBusy(url)
    try {
      const resp = await fetch(`${API}${url}`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message
        throw new Error(msg || 'Не удалось выполнить действие')
      }
      await load()
    } catch (e: any) {
      setError(e?.message || 'Ошибка')
    } finally {
      setBusy(null)
    }
  }

  const reject = (url: string) => {
    const reason = window.prompt('Причина отклонения (увидит автор):', 'Запрещённая тематика')
    if (!reason?.trim()) return
    void act(url, { reason: reason.trim() })
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Стоп-слова</h2>
        <p className="text-telegram-textSecondary text-sm">
          Объявления и предложения, которые не ушли блогерам: {listings.length + offers.length}
        </p>
      </div>
      {error && <div className="rounded-xl bg-red-500/10 text-red-400 px-4 py-3 text-sm">{error}</div>}

      {listings.length === 0 && offers.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-telegram-textSecondary">Очередь пуста</CardContent>
        </Card>
      ) : null}

      {listings.map((listing) => (
        <Card key={listing.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <Badge variant="warning">Объявление</Badge>
              <span className="truncate">{listing.title}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="whitespace-pre-wrap text-telegram-textSecondary">{listing.description}</p>
            {!!listing.moderationHits?.length && (
              <div className="text-amber-300">Сработало: {listing.moderationHits.join(', ')}</div>
            )}
            <ListingAuthorInfo author={resolveListingAuthor(listing)} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy !== null} onClick={() => act(`/admin/listings/${listing.id}/approve`)}>
                Одобрить
              </Button>
              <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => reject(`/admin/listings/${listing.id}/reject`)}>
                Отклонить
              </Button>
              <Link href={`/admin/listings/${listing.id}`} className="text-telegram-primary self-center hover:underline">
                Открыть
              </Link>
            </div>
          </CardContent>
        </Card>
      ))}

      {offers.map((offer) => (
        <Card key={offer.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <Badge variant="warning">Предложение</Badge>
              <span className="truncate">{offer.projectTitle || 'Без названия'}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="whitespace-pre-wrap text-telegram-textSecondary">{offer.message || offer.projectDescription || '—'}</p>
            {offer.moderationHits && <div className="text-amber-300">Сработало: {offer.moderationHits}</div>}
            <div className="text-telegram-textSecondary">{offerAuthorLine(offer.advertiser?.user)}</div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy !== null} onClick={() => act(`/admin/offers/${offer.id}/approve`)}>
                Одобрить
              </Button>
              <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => reject(`/admin/offers/${offer.id}/reject`)}>
                Отклонить
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
