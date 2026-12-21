'use client'

import { useMemo } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { indexRates, type NightlyRates } from '@/lib/landingBuilder/availability/nightlyRates'
import {
  fetchBeds24Quote,
  fetchChannelReading,
  fetchChannelSettings,
  fetchPriceCalendar,
  saveChannelSettings,
} from '@/lib/priceCheck/client/api'
import type { ChannelLinks } from '@/lib/priceCheck/channelTargets'
import type { StayQuery } from '@/lib/priceCheck/stay'
import { CHANNEL_IDS, type Beds24Quote, type ChannelId, type ChannelReading, type ChannelSettings } from '@/lib/priceCheck/types'

const FIVE_MINUTES = 5 * 60 * 1000
const ROOT = 'price-check'

/** Results stay as they were read until the user asks to read again. */
const READ_ONCE = { staleTime: Infinity, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } as const

export interface PriceCalendarState {
  rates: NightlyRates
  isLoading: boolean
  isError: boolean
}

export function usePriceCalendar(roomId: string | undefined, enabled: boolean): PriceCalendarState {
  const query = useQuery({
    queryKey: [ROOT, 'calendar', roomId ?? 'default'],
    queryFn: () => fetchPriceCalendar(roomId),
    enabled,
    staleTime: FIVE_MINUTES,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const nights = query.data
  const rates = useMemo(() => (nights && nights.length > 0 ? indexRates(nights) : null), [nights])
  return {
    rates,
    isLoading: enabled && query.isPending,
    isError: query.isError,
  }
}

const settingsKey = (roomId: string | undefined) => [ROOT, 'settings', roomId ?? 'default']

export function useChannelSettings(roomId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: settingsKey(roomId),
    queryFn: () => fetchChannelSettings(roomId),
    enabled,
    staleTime: FIVE_MINUTES,
    retry: 1,
    refetchOnWindowFocus: false,
  })
}

export function useSaveChannelSettings(roomId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (links: ChannelLinks) => saveChannelSettings(roomId, links),
    onSuccess: (settings: ChannelSettings) => {
      queryClient.setQueryData(settingsKey(roomId), settings)
      // A new link changes what the readers open.
      void queryClient.invalidateQueries({ queryKey: [ROOT, 'reading', roomId ?? 'default'] })
    },
  })
}

export interface ChannelReadingState {
  channel: ChannelId
  reading: ChannelReading | undefined
  isReading: boolean
  error: string | null
  reread: () => void
}

export interface PriceCheckRun {
  quote: Beds24Quote | undefined
  isQuoteLoading: boolean
  quoteError: string | null
  channels: ChannelReadingState[]
  isRunning: boolean
  /** Read Beds24 and every channel again for the same stay. */
  rerunAll: () => void
}

const errorText = (error: unknown): string | null => (error instanceof Error ? error.message : error ? 'הבקשה נכשלה' : null)

/** Beds24's price and one reading per channel for `stay`; idle while `stay` is null. */
export function usePriceCheckRun(roomId: string | undefined, stay: StayQuery | null): PriceCheckRun {
  const room = roomId ?? 'default'
  const enabled = stay !== null

  const quote = useQuery({
    queryKey: [ROOT, 'quote', room, stay],
    queryFn: () => fetchBeds24Quote(roomId, stay!),
    enabled,
    ...READ_ONCE,
  })

  const readings = useQueries({
    queries: CHANNEL_IDS.map((channel) => ({
      queryKey: [ROOT, 'reading', room, channel, stay],
      queryFn: () => fetchChannelReading(roomId, channel, stay!),
      enabled,
      ...READ_ONCE,
    })),
  })

  const channels = CHANNEL_IDS.map((channel, index): ChannelReadingState => {
    const query = readings[index]
    return {
      channel,
      reading: query.data,
      isReading: enabled && query.isFetching,
      error: query.isFetching ? null : errorText(query.error),
      reread: () => void query.refetch(),
    }
  })

  return {
    quote: quote.data,
    isQuoteLoading: enabled && quote.isFetching,
    quoteError: quote.isFetching ? null : errorText(quote.error),
    channels,
    isRunning: enabled && (quote.isFetching || channels.some((channel) => channel.isReading)),
    rerunAll: () => {
      void quote.refetch()
      for (const channel of channels) channel.reread()
    },
  }
}
