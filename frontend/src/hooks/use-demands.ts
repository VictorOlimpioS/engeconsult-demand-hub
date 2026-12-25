import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { INSIGHTS_QUERY_KEY } from "@/hooks/use-insights";
import { PEOPLE_QUERY_KEY } from "@/hooks/use-people";
import type { ApiError } from "@/lib/api-client";
import type {
  DemandListParams,
  DemandListResponse,
  DemandResponse,
  DemandWritePayload,
} from "@/schemas/demand";
import {
  createDemand,
  deleteDemand,
  listDemands,
  updateDemand,
} from "@/services/demands";

export const DEMANDS_QUERY_KEY = ["demands"] as const;

export interface UpdateDemandVariables {
  id: string;
  payload: DemandWritePayload;
}

export function useDemandsList(params: DemandListParams = {}) {
  return useQuery<DemandListResponse, ApiError>({
    queryKey: [...DEMANDS_QUERY_KEY, params],
    queryFn: ({ signal }) => listDemands(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useCreateDemand() {
  const queryClient = useQueryClient();

  return useMutation<DemandResponse, ApiError, DemandWritePayload>({
    mutationFn: (payload) => createDemand(payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: DEMANDS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: INSIGHTS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: PEOPLE_QUERY_KEY }),
      ]);
    },
  });
}

export function useUpdateDemand() {
  const queryClient = useQueryClient();

  return useMutation<DemandResponse, ApiError, UpdateDemandVariables>({
    mutationFn: ({ id, payload }) => updateDemand(id, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: DEMANDS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: INSIGHTS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: PEOPLE_QUERY_KEY }),
      ]);
    },
  });
}

export function useDeleteDemand() {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: (id) => deleteDemand(id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: DEMANDS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: INSIGHTS_QUERY_KEY }),
      ]);
    },
  });
}
