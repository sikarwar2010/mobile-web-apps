import type { QcStatus, SurveyRecord, SurveyStatus } from "@/features/surveys/types"
import {
  getFieldMetrics,
  getSurveyAuditHistory,
  getSurveyRecord,
  listSurveys,
  listUlbPinCodes,
  listWards,
  type SurveyListParams,
} from "@/services/api/surveys"
import { saveOfflineCopy, withOfflineCopy } from "@/lib/storage/offline-copy"
import { useAuth } from "@clerk/expo"
import {
  queryOptions,
  useInfiniteQuery,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query"
import { useCallback, useMemo } from "react"

import { mergeCoOwners } from "../lib/owner-mapping"
import { isLocalId } from "../offline/outbox"

/**
 * Survey data is user-owned: every key carries the Clerk userId so one user's cached
 * records, lists, and metrics can never be read under another user's session.
 */
export const surveyKeys = {
  owner: (clerkUserId: string) => ["surveys", clerkUserId] as const,
  record: (clerkUserId: string, id: string) => ["surveys", clerkUserId, "record", id] as const,
  lists: (clerkUserId: string) => ["surveys", clerkUserId, "list"] as const,
  list: (clerkUserId: string, params: Omit<SurveyListParams, "cursor">) =>
    ["surveys", clerkUserId, "list", params] as const,
  metricsAll: (clerkUserId: string) => ["surveys", clerkUserId, "metrics"] as const,
  metrics: (clerkUserId: string, scope: "self" | "team") => ["surveys", clerkUserId, "metrics", scope] as const,
  /** Ward catalog is shared reference data, not user-owned. */
  wards: (ulbId: string) => ["wards", ulbId] as const,
  /** ULB PIN catalog is shared reference data, not user-owned. */
  pinCodes: (ulbId: string) => ["ulb-pin-codes", ulbId] as const,
}

/** Current Clerk userId, or "" while Clerk has no signed-in user (queries stay disabled). */
function useCacheOwner(): string {
  const { userId } = useAuth()
  return userId ?? ""
}

export function localDayStartIso(): string {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
}

export function useFieldMetrics(scope: "self" | "team") {
  const owner = useCacheOwner()
  return useQuery({
    queryKey: surveyKeys.metrics(owner, scope),
    queryFn: () => withOfflineCopy(owner, `metrics:${scope}`, () => getFieldMetrics(scope, localDayStartIso())),
    enabled: Boolean(owner),
    staleTime: 60_000,
  })
}

export function useSurveyRecord(id: string | undefined) {
  const owner = useCacheOwner()
  return useQuery({
    queryKey: surveyKeys.record(owner, id ?? ""),
    queryFn: () => withOfflineCopy(owner, `record:${id ?? ""}`, () => getSurveyRecord(id ?? "")),
    enabled: Boolean(owner && id && !isLocalId(id)),
    staleTime: 5 * 60_000,
  })
}

export type SurveyListFilter = {
  surveyStatus?: SurveyStatus
  qcStatus?: QcStatus
  surveyorId?: string
  wardId?: string
  search?: string
  dateFrom?: string
}

export function useSurveyList(filter: SurveyListFilter, enabled = true) {
  const owner = useCacheOwner()
  return useInfiniteQuery({
    queryKey: surveyKeys.list(owner, filter),
    queryFn: ({ pageParam, signal }) => {
      const load = () => listSurveys({ ...filter, cursor: pageParam, limit: 20 }, signal)
      // Only the first page of an unsearched list is worth keeping for offline use.
      if (pageParam || filter.search) return load()
      return withOfflineCopy(owner, `list:${JSON.stringify(filter)}`, load)
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.meta.nextCursor,
    enabled: enabled && Boolean(owner),
    staleTime: 30_000,
  })
}

function listItems(data: { pages: { items: SurveyRecord[] }[] } | undefined): SurveyRecord[] {
  return data?.pages.flatMap((page) => page.items) ?? []
}

/**
 * One list built from one or two status filters. The endpoint accepts a single status, and "Drafts" and
 * "Needs correction" each cover two.
 */
export function useMergedSurveyList(first: SurveyListFilter, second: SurveyListFilter | null, enabled = true) {
  const a = useSurveyList(first, enabled)
  const b = useSurveyList(second ?? first, enabled && second !== null)
  const useSecond = second !== null
  const items = useMemo(() => {
    const merged = new Map<string, SurveyRecord>()
    for (const item of listItems(a.data)) merged.set(item.id, item)
    if (useSecond) for (const item of listItems(b.data)) merged.set(item.id, item)
    return [...merged.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }, [a.data, b.data, useSecond])
  return {
    items,
    isLoading: a.isLoading || (useSecond && b.isLoading),
    isError: a.isError || (useSecond && b.isError),
    error: a.error ?? (useSecond ? b.error : null),
    isFetchingNextPage: a.isFetchingNextPage || (useSecond && b.isFetchingNextPage),
    refetch: () => Promise.all([a.refetch(), useSecond ? b.refetch() : null]),
    fetchNextPage: () => {
      if (a.hasNextPage && !a.isFetchingNextPage) void a.fetchNextPage()
      if (useSecond && b.hasNextPage && !b.isFetchingNextPage) void b.fetchNextPage()
    },
  }
}

export function useSurveyHistory(id: string) {
  const owner = useCacheOwner()
  return useQuery({
    queryKey: [...surveyKeys.record(owner, id), "history"],
    queryFn: () => getSurveyAuditHistory(id),
    enabled: Boolean(owner && id && !isLocalId(id)),
  })
}

function wardsQuery(owner: string, ulbId: string | null) {
  return queryOptions({
    queryKey: surveyKeys.wards(ulbId ?? ""),
    queryFn: () => withOfflineCopy(owner, `wards:${ulbId ?? ""}`, () => listWards(ulbId ?? "")),
    enabled: Boolean(owner && ulbId),
    staleTime: 30 * 60_000,
  })
}

function pinCodesQuery(owner: string, ulbId: string | null) {
  return queryOptions({
    queryKey: surveyKeys.pinCodes(ulbId ?? ""),
    queryFn: () => withOfflineCopy(owner, `pins:${ulbId ?? ""}`, () => listUlbPinCodes(ulbId ?? "")),
    enabled: Boolean(owner && ulbId),
    staleTime: 30 * 60_000,
  })
}

export function useUlbWards(ulbId: string | null) {
  return useQuery(wardsQuery(useCacheOwner(), ulbId))
}

export function useUlbPinCodes(ulbId: string | null) {
  return useQuery(pinCodesQuery(useCacheOwner(), ulbId))
}

/**
 * Downloads the lists the survey form needs for every assigned city, so a survey can be filled in from start
 * to finish without a connection even when those steps were never opened online.
 */
export function useOfflineReferenceData(ulbIds: readonly string[]): void {
  const owner = useCacheOwner()
  useQueries({ queries: ulbIds.map((id) => wardsQuery(owner, id)) })
  useQueries({ queries: ulbIds.map((id) => pinCodesQuery(owner, id)) })
}

/** Saved changes must also reach the offline copy, or reopening without a connection would show older answers. */
function keepRecordOffline(queryClient: QueryClient, owner: string, id: string): void {
  const record = queryClient.getQueryData<SurveyRecord>(surveyKeys.record(owner, id))
  if (record) void saveOfflineCopy(owner, `record:${id}`, record)
}

/** Replaces the cached record with a complete one from the server. */
export function replaceRecordCache(queryClient: QueryClient, owner: string, record: SurveyRecord): void {
  if (!owner) return
  queryClient.setQueryData<SurveyRecord>(surveyKeys.record(owner, record.id), record)
  keepRecordOffline(queryClient, owner, record.id)
}

/** Writes a server-confirmed survey row into the record cache, keeping the QC thread the PATCH response omits. */
export function writeRecordCache(queryClient: QueryClient, owner: string, next: SurveyRecord): void {
  if (!owner) return
  queryClient.setQueryData<SurveyRecord>(surveyKeys.record(owner, next.id), (prev) => ({
    ...next,
    qcRemarkThread: next.qcRemarkThread ?? prev?.qcRemarkThread,
    coOwners: mergeCoOwners(prev?.coOwners, next.coOwners),
    rentals: mergeCoOwners(prev?.rentals, next.rentals),
  }))
  keepRecordOffline(queryClient, owner, next.id)
}

/** Applies a server-confirmed child change (floor, co-owner, photo) to the cached record. */
export function updateRecordCache(
  queryClient: QueryClient,
  owner: string,
  id: string,
  update: (record: SurveyRecord) => SurveyRecord
): void {
  if (!owner) return
  queryClient.setQueryData<SurveyRecord>(surveyKeys.record(owner, id), (prev) => (prev ? update(prev) : prev))
  keepRecordOffline(queryClient, owner, id)
}

export type RecordCache = {
  write: (next: SurveyRecord) => void
  update: (id: string, update: (record: SurveyRecord) => SurveyRecord) => void
}

/** Record-cache writers bound to the signed-in Clerk user. */
export function useRecordCache(): RecordCache {
  const queryClient = useQueryClient()
  const owner = useCacheOwner()
  return useMemo(
    () => ({
      write: (next) => writeRecordCache(queryClient, owner, next),
      update: (id, update) => updateRecordCache(queryClient, owner, id, update),
    }),
    [queryClient, owner]
  )
}

/** Refetches one survey and its history, for a screen that changed it on the server. */
export function useRefreshSurvey(id: string) {
  const queryClient = useQueryClient()
  const owner = useCacheOwner()
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: surveyKeys.record(owner, id) }),
    [queryClient, owner, id]
  )
}

/** After a lifecycle change (create/submit/reopen) the dashboards and lists must re-read the server. */
export function useInvalidateSurveyLists() {
  const queryClient = useQueryClient()
  const owner = useCacheOwner()
  return useCallback(() => {
    if (!owner) return
    void queryClient.invalidateQueries({ queryKey: surveyKeys.lists(owner) })
    void queryClient.invalidateQueries({ queryKey: surveyKeys.metricsAll(owner) })
    void queryClient.invalidateQueries({ queryKey: ["notifications", owner] })
    void queryClient.invalidateQueries({ queryKey: ["admin", owner] })
  }, [queryClient, owner])
}
