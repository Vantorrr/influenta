'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { 
  Search, 
  Clock, 
  Plus,
  Briefcase,
  ShieldCheck,
  Pin
} from 'lucide-react'
import { Layout } from '@/components/layout/Layout'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { listingsApi } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import { formatPrice, getCategoryLabel } from '@/lib/utils'
import { CATEGORY_LABELS } from '@/lib/constants'
import { Listing } from '@/types'

const LISTING_CATEGORIES = Object.keys(CATEGORY_LABELS)

export default function ListingsPage() {
  const router = useRouter()
  const { user } = useAuth()
  const [listings, setListings] = useState<Listing[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<'all' | 'my'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])
  const [moderationNotice, setModerationNotice] = useState(false)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('tab') === 'my') setActiveTab('my')
    if (params.get('moderation') === '1') setModerationNotice(true)
  }, [])

  useEffect(() => {
    loadListings()
  }, [activeTab, selectedCategories])

  const loadListings = async (isSearch = false) => {
    // Если это поиск и у нас уже есть данные, не показываем загрузку на весь экран
    if (!isSearch || listings.length === 0) {
      setIsLoading(true)
    }
    
    try {
      let data
      if (activeTab === 'my') {
        data = await listingsApi.getMyListings(1, 50)
      } else {
        data = await listingsApi.search({
          search: searchQuery,
          categories: selectedCategories.length ? (selectedCategories as any) : undefined,
        }, 1, 50)
      }
      setListings(Array.isArray(data?.data) ? data.data : [])
    } catch (error) {
      console.error(error)
    } finally {
      setIsLoading(false)
    }
  }

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    )
  }

  // Дебаунс поиска
  useEffect(() => {
    const timer = setTimeout(() => {
      if (activeTab === 'all') loadListings(true)
    }, 500)
    return () => clearTimeout(timer)
  }, [searchQuery])

  const isAdvertiser = user?.role === 'advertiser'

  return (
    <Layout>
      <div className="container py-4 space-y-6 pb-24">
        {/* Header */}
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-white">Задания</h1>
          {isAdvertiser && (
            <Link href="/listings/create">
              <Button 
                size="sm" 
                className="bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 border-0 shadow-lg shadow-blue-500/20"
              >
                <Plus className="w-4 h-4 mr-1" />
                Создать
              </Button>
            </Link>
          )}
        </div>

        {moderationNotice && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            Объявление отправлено на модерацию. Блогеры увидят его после проверки.
          </div>
        )}

        {/* Tabs & Search */}
        <div className="space-y-4">
          {isAdvertiser && (
            <div className="flex bg-[#1C1E20] p-1 rounded-xl border border-white/5">
              <button
                onClick={() => setActiveTab('all')}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${
                  activeTab === 'all' 
                    ? 'bg-white/10 text-white shadow-sm' 
                    : 'text-white/50 hover:text-white/80'
                }`}
              >
                Все задания
              </button>
              <button
                onClick={() => setActiveTab('my')}
                className={`flex-1 py-2 text-sm font-medium rounded-lg transition-all ${
                  activeTab === 'my' 
                    ? 'bg-white/10 text-white shadow-sm' 
                    : 'text-white/50 hover:text-white/80'
                }`}
              >
                Мои объявления
              </button>
            </div>
          )}

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
            <Input 
              placeholder="Поиск по названию..." 
              className="pl-9 bg-[#1C1E20] border-white/5 focus:border-blue-500/50 h-11"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {activeTab === 'all' && (
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-none">
              {LISTING_CATEGORIES.map((cat) => {
                const active = selectedCategories.includes(cat)
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-blue-500/20 border-blue-500/40 text-blue-300'
                        : 'bg-[#1C1E20] border-white/5 text-white/50'
                    }`}
                  >
                    {CATEGORY_LABELS[cat] || cat}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Listings Grid */}
        {isLoading && listings.length === 0 ? (
          <div className="flex justify-center py-10">
            <div className="animate-spin w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full" />
          </div>
        ) : listings.length > 0 ? (
          <div className="grid gap-3">
            {listings.map((listing) => (
              <Link 
                key={listing.id} 
                href={`/listings/${listing.id}`} 
                className="block touch-manipulation active:scale-[0.99] transition-transform"
              >
                <Card className={`p-5 transition-colors shadow-sm ${
                  listing.useSafeDeal
                    ? 'bg-emerald-500/[0.06] border-emerald-500/40 hover:border-emerald-500/60 shadow-emerald-500/5'
                    : 'bg-[#1C1E20] border-white/5 hover:border-white/10'
                }`}>
                  <div className="flex flex-wrap gap-2 mb-3">
                    {(listing.status === 'pending_moderation' || (listing as any).onModeration) && (
                      <div className="inline-flex items-center px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs font-semibold">
                        На модерации
                      </div>
                    )}
                    {(listing as any).moderationStatus === 'rejected' && (
                      <div className="inline-flex items-center px-2.5 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-semibold">
                        Отклонено{(listing as any).moderationReason ? `: ${(listing as any).moderationReason}` : ''}
                      </div>
                    )}
                    {listing.isPinned && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-semibold">
                        <Pin className="w-3.5 h-3.5" />
                        Закреплено
                      </div>
                    )}
                    {listing.useSafeDeal && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Безопасная сделка
                      </div>
                    )}
                  </div>
                  <div className="flex justify-between items-start mb-3">
                    <h3 className="text-lg font-bold text-white leading-snug flex-1 pr-4">
                      {listing.title}
                    </h3>
                    <Badge variant="default" className="bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold hover:bg-blue-500/20 shrink-0">
                      {listing.budget > 0 ? formatPrice(listing.budget) : 'Договорная'}
                    </Badge>
                  </div>
                  
                  <p className="text-sm text-white/60 line-clamp-2 mb-4 leading-relaxed">
                    {listing.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-2">
                    {listing.targetCategories?.slice(0, 3).map(cat => (
                      <Badge key={cat} variant="default" className="bg-[#2A2A2A] text-white/70 border border-white/5 font-normal text-xs hover:bg-[#333]">
                        {getCategoryLabel(cat)}
                      </Badge>
                    ))}
                    
                    {listing.requirements?.minSubscribers && (
                       <Badge variant="default" className="bg-[#2A2A2A] text-white/70 border border-white/5 font-normal text-xs hover:bg-[#333]">
                         от {listing.requirements.minSubscribers / 1000}k подп.
                       </Badge>
                    )}

                    {listing.deadline && (
                      <span className="text-xs text-white/40 ml-auto flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(listing.deadline).toLocaleDateString('ru-RU')}
                      </span>
                    )}
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        ) : (
          <div className="text-center py-12 text-white/30">
            <Briefcase className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p>Заданий пока нет</p>
            {isAdvertiser && activeTab === 'my' && (
              <Button 
                variant="ghost" 
                onClick={() => router.push('/listings/create')}
                className="text-blue-400 mt-2 hover:text-blue-300"
              >
                Создать первое
              </Button>
            )}
          </div>
        )}
      </div>
    </Layout>
  )
}
